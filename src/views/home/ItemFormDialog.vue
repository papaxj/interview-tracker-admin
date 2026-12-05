<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import {
  createItem,
  getItemDetail,
  updateItem,
  uploadHomeImage,
  type HomeItemSaveRequest,
  type HomeLocationVo,
} from '@/api/home'
import type { SysDictItemVo } from '@/api/dict'

const props = defineProps<{
  modelValue: boolean
  itemId?: number
  locations: HomeLocationVo[]
  categoryOptions: SysDictItemVo[]
  unitOptions: SysDictItemVo[]
  defaultLocationId?: number
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'saved'): void
}>()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const isEdit = computed(() => Boolean(props.itemId))
const formRef = ref<FormInstance>()
const loading = ref(false)
const submitting = ref(false)

function emptyForm(): HomeItemSaveRequest {
  return {
    locationId: props.defaultLocationId ?? props.locations[0]?.id ?? 0,
    name: '',
    category: '',
    quantity: 1,
    unit: '件',
    brandModel: '',
    purchaseDate: '',
    price: undefined,
    warrantyDate: '',
    expireDate: '',
    status: 1,
    tags: '',
    remark: '',
    photoUrls: [],
  }
}

const form = reactive<HomeItemSaveRequest>(emptyForm())

const rules: FormRules = {
  name: [{ required: true, message: '请输入物品名称', trigger: 'blur' }],
  locationId: [{ required: true, message: '请选择存放位置', trigger: 'change' }],
}

const locationMap = computed(() => new Map(props.locations.map((item) => [item.id, item])))

function locationPath(id: number): string {
  const parts: string[] = []
  let current = locationMap.value.get(id)
  let guard = 0
  while (current && guard < 20) {
    parts.unshift(current.name)
    current = current.parentId ? locationMap.value.get(current.parentId) : undefined
    guard += 1
  }
  return parts.join(' / ')
}

async function initForm() {
  Object.assign(form, emptyForm())
  if (!props.itemId) return
  loading.value = true
  try {
    const data = await getItemDetail(props.itemId)
    Object.assign(form, {
      ...data,
      photoUrls: [...(data.photoUrls ?? [])],
      purchaseDate: data.purchaseDate ?? '',
      warrantyDate: data.warrantyDate ?? '',
      expireDate: data.expireDate ?? '',
    })
  } finally {
    loading.value = false
  }
}

watch(visible, (open) => {
  if (open) void initForm()
})

async function handleUpload(options: { file: File }) {
  if (form.photoUrls.length >= 9) {
    ElMessage.warning('最多上传 9 张照片')
    return
  }
  try {
    const result = await uploadHomeImage(options.file)
    form.photoUrls.push(result.url)
    ElMessage.success('照片上传成功')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '照片上传失败')
  }
}

function removePhoto(index: number) {
  form.photoUrls.splice(index, 1)
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    if (props.itemId) {
      await updateItem(props.itemId, { ...form })
      ElMessage.success('更新成功')
    } else {
      await createItem({ ...form })
      ElMessage.success('创建成功')
    }
    visible.value = false
    emit('saved')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="isEdit ? '编辑物品' : '新增物品'"
    width="760px"
    destroy-on-close
  >
    <el-form ref="formRef" v-loading="loading" :model="form" :rules="rules" label-width="90px">
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="物品名称" prop="name">
            <el-input v-model="form.name" placeholder="请输入物品名称" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="存放位置" prop="locationId">
            <el-select v-model="form.locationId" placeholder="请选择位置" style="width: 100%" filterable>
              <el-option
                v-for="location in locations"
                :key="location.id"
                :label="locationPath(location.id)"
                :value="location.id"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="分类">
            <el-select
              v-model="form.category"
              placeholder="可输入新分类"
              style="width: 100%"
              filterable
              allow-create
              default-first-option
              clearable
            >
              <el-option
                v-for="option in categoryOptions"
                :key="option.id"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="数量">
            <el-input-number v-model="form.quantity" :min="0" style="width: 100%" />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="单位">
            <el-select
              v-model="form.unit"
              placeholder="单位"
              style="width: 100%"
              filterable
              allow-create
              default-first-option
              clearable
            >
              <el-option
                v-for="option in unitOptions"
                :key="option.id"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="品牌型号">
            <el-input v-model="form.brandModel" placeholder="例如：MacBook Air M2" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="购买价格">
            <el-input-number
              v-model="form.price"
              :min="0"
              :precision="2"
              :controls="false"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="购买日期">
            <el-date-picker
              v-model="form.purchaseDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="选择日期"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="保修到期">
            <el-date-picker
              v-model="form.warrantyDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="选择日期"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="有效期至">
            <el-date-picker
              v-model="form.expireDate"
              type="date"
              value-format="YYYY-MM-DD"
              placeholder="选择日期"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="状态">
            <el-radio-group v-model="form.status">
              <el-radio :value="1">在用</el-radio>
              <el-radio :value="2">闲置</el-radio>
              <el-radio :value="3">已处理</el-radio>
            </el-radio-group>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="标签">
            <el-input v-model="form.tags" placeholder="多个标签用英文逗号分隔" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="备注">
            <el-input v-model="form.remark" type="textarea" :rows="2" placeholder="补充说明，例如购买渠道、保修电话" />
          </el-form-item>
        </el-col>
        <el-col :span="24">
          <el-form-item label="照片">
            <div class="photo-list">
              <div v-for="(url, index) in form.photoUrls" :key="`${url}-${index}`" class="photo-item">
                <el-image :src="url" fit="cover" class="photo-thumb" :preview-src-list="form.photoUrls" />
                <span class="photo-remove" @click="removePhoto(index)">×</span>
              </div>
              <el-upload
                :show-file-list="false"
                :http-request="handleUpload"
                accept="image/*"
                class="photo-upload"
              >
                <el-button plain>上传照片</el-button>
              </el-upload>
              <span class="photo-tip">最多 9 张，单张不超过 10MB</span>
            </div>
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
.photo-list {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.photo-item {
  position: relative;
  width: 72px;
  height: 72px;
}

.photo-thumb {
  width: 72px;
  height: 72px;
  border-radius: 6px;
  border: 1px solid #e5e7eb;
}

.photo-remove {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 18px;
  height: 18px;
  line-height: 16px;
  text-align: center;
  border-radius: 50%;
  background: #ef4444;
  color: #fff;
  cursor: pointer;
}

.photo-tip {
  color: #9ca3af;
  font-size: 12px;
}
</style>
