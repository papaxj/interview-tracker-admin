<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import {
  createLocation,
  deleteItem,
  deleteLocation,
  getItemList,
  getLocationTree,
  updateLocation,
  type HomeItemVo,
  type HomeLocationSaveRequest,
  type HomeLocationVo,
} from '@/api/home'
import type { SysDictItemVo } from '@/api/dict'
import { usePagination } from '@/composables/usePagination'
import { useDictLabel } from '@/composables/useDictLabel'
import { DICT, HOME_DICTS } from '@/constants/dict-keys'
import { formatDate, formatMoney } from '@/utils/format'
import ItemFormDialog from './ItemFormDialog.vue'

interface TreeNode {
  id: number
  label: string
  itemCount: number
  children: TreeNode[]
}

const { loadDicts, getOptions, translate } = useDictLabel()

const locations = ref<HomeLocationVo[]>([])
const currentNode = ref<TreeNode | null>(null)
const treeProps = { children: 'children', label: 'label' }

const keyword = ref('')
const category = ref('')
const status = ref<number | undefined>(undefined)
const tag = ref('')

const { loading, list, total, page, size, load, handlePageChange, handleSizeChange } =
  usePagination<HomeItemVo>((p, s) =>
    getItemList({
      page: p,
      size: s,
      locationId: selectedLocationId.value,
      keyword: keyword.value || undefined,
      category: category.value || undefined,
      status: status.value,
      tag: tag.value || undefined,
    }),
  )

const selectedLocationId = computed(() => currentNode.value?.id)

const treeData = computed<TreeNode[]>(() => {
  const map = new Map<number, TreeNode>()
  for (const row of locations.value) {
    map.set(row.id, { id: row.id, label: row.name, itemCount: row.itemCount ?? 0, children: [] })
  }
  const roots: TreeNode[] = []
  for (const row of locations.value) {
    const node = map.get(row.id)!
    const parent = row.parentId ? map.get(row.parentId) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
})

const categoryOptions = computed<SysDictItemVo[]>(() => getOptions(DICT.HOME_ITEM_CATEGORY))
const unitOptions = computed<SysDictItemVo[]>(() => getOptions(DICT.HOME_ITEM_UNIT))
const locationTypeOptions = computed<SysDictItemVo[]>(() => getOptions(DICT.HOME_LOCATION_TYPE))

const statusMap: Record<number, { label: string; type: 'success' | 'warning' | 'info' }> = {
  1: { label: '在用', type: 'success' },
  2: { label: '闲置', type: 'warning' },
  3: { label: '已处理', type: 'info' },
}

function statusInfo(value?: number) {
  return statusMap[value ?? 1] ?? statusMap[1]
}

function locationPath(id: number): string {
  const map = new Map(locations.value.map((item) => [item.id, item]))
  const parts: string[] = []
  let current = map.get(id)
  let guard = 0
  while (current && guard < 20) {
    parts.unshift(current.name)
    current = current.parentId ? map.get(current.parentId) : undefined
    guard += 1
  }
  return parts.join(' / ')
}

function findTreeNode(nodes: TreeNode[], id: number): TreeNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    const found = findTreeNode(node.children, id)
    if (found) return found
  }
  return null
}

async function loadLocations() {
  locations.value = await getLocationTree()
  if (currentNode.value) {
    currentNode.value = findTreeNode(treeData.value, currentNode.value.id)
  }
}

async function fetchList() {
  if (page.value !== 1) page.value = 1
  await load()
}

function handleSearch() {
  void fetchList()
}

function clearLocation() {
  currentNode.value = null
  void fetchList()
}

function handleNodeClick(data: TreeNode) {
  currentNode.value = data
  void fetchList()
}

// ---------- 位置表单 ----------
const locationDialogVisible = ref(false)
const locationEditingId = ref<number | null>(null)
const locationFormRef = ref<FormInstance>()
const locationForm = reactive<HomeLocationSaveRequest>({
  parentId: null,
  name: '',
  type: 'ROOM',
  sortOrder: 0,
  remark: '',
})

const locationRules: FormRules = {
  name: [{ required: true, message: '请输入位置名称', trigger: 'blur' }],
}

const parentOptions = computed(() =>
  locations.value.filter((item) => item.id !== locationEditingId.value),
)

function openLocationDialog(mode: 'create' | 'edit') {
  if (mode === 'edit' && currentNode.value) {
    const original = locations.value.find((item) => item.id === currentNode.value?.id)
    locationEditingId.value = currentNode.value.id
    Object.assign(locationForm, {
      parentId: original?.parentId ?? null,
      name: original?.name ?? '',
      type: original?.type ?? 'ROOM',
      sortOrder: original?.sortOrder ?? 0,
      remark: original?.remark ?? '',
    })
  } else {
    locationEditingId.value = null
    Object.assign(locationForm, {
      parentId: selectedLocationId.value ?? null,
      name: '',
      type: 'ROOM',
      sortOrder: 0,
      remark: '',
    })
  }
  locationDialogVisible.value = true
}

async function saveLocation() {
  const valid = await locationFormRef.value?.validate().catch(() => false)
  if (!valid) return
  try {
    if (locationEditingId.value) {
      await updateLocation(locationEditingId.value, { ...locationForm })
      ElMessage.success('位置已更新')
    } else {
      await createLocation({ ...locationForm })
      ElMessage.success('位置已创建')
    }
    locationDialogVisible.value = false
    await loadLocations()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败')
  }
}

async function removeLocation() {
  if (!currentNode.value) return
  const node = currentNode.value
  await ElMessageBox.confirm(`确定删除位置「${node.label}」？`, '提示', { type: 'warning' })
  try {
    await deleteLocation(node.id)
    currentNode.value = null
    await loadLocations()
    await fetchList()
    ElMessage.success('位置已删除')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败')
  }
}

// ---------- 物品表单 ----------
const itemDialogVisible = ref(false)
const editingItemId = ref<number | undefined>(undefined)
const defaultLocationId = ref<number | undefined>(undefined)

function openItemForm(item?: HomeItemVo) {
  editingItemId.value = item?.id
  defaultLocationId.value = item?.locationId ?? selectedLocationId.value ?? locations.value[0]?.id
  itemDialogVisible.value = true
}

function onItemSaved() {
  void fetchList()
  void loadLocations()
}

async function removeItem(row: HomeItemVo) {
  await ElMessageBox.confirm(`确定删除物品「${row.name}」？`, '提示', { type: 'warning' })
  try {
    await deleteItem(row.id)
    ElMessage.success('删除成功')
    await fetchList()
    await loadLocations()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败')
  }
}

onMounted(async () => {
  await loadDicts(HOME_DICTS)
  await loadLocations()
  await fetchList()
})
</script>

<template>
  <div class="home-page">
    <el-card shadow="never" class="location-card">
      <template #header>
        <div class="panel-header">
          <span>存放位置</span>
          <el-button link type="primary" @click="openLocationDialog('create')">新增位置</el-button>
        </div>
      </template>

      <div
        class="all-locations"
        :class="{ 'is-active': !currentNode }"
        @click="clearLocation"
      >
        全部位置
      </div>
      <el-tree
        :data="treeData"
        :props="treeProps"
        :highlight-current="true"
        :current-node-key="selectedLocationId"
        node-key="id"
        default-expand-all
        @node-click="handleNodeClick"
      >
        <template #default="{ data }">
          <span class="tree-node">
            <span>{{ data.label }}</span>
            <span class="tree-node__count">{{ data.itemCount }}</span>
          </span>
        </template>
      </el-tree>
      <div v-if="currentNode" class="location-actions">
        <el-button size="small" @click="openLocationDialog('edit')">编辑位置</el-button>
        <el-button size="small" type="danger" plain @click="removeLocation">删除位置</el-button>
      </div>
    </el-card>

    <el-card shadow="never" class="item-card">
      <template #header>
        <div class="panel-header">
          <span>
            物品清单
            <span v-if="currentNode" class="panel-header__hint">· {{ currentNode.label }}</span>
          </span>
          <el-button type="primary" :disabled="locations.length === 0" @click="openItemForm()">
            新增物品
          </el-button>
        </div>
      </template>

      <div class="toolbar">
        <el-input
          v-model="keyword"
          placeholder="搜索名称/品牌/备注"
          clearable
          prefix-icon="Search"
          style="width: 220px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-select
          v-model="category"
          placeholder="全部分类"
          style="width: 140px"
          clearable
          filterable
          @change="handleSearch"
        >
          <el-option
            v-for="option in categoryOptions"
            :key="option.id"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
        <el-select
          v-model="status"
          placeholder="全部状态"
          style="width: 120px"
          clearable
          @change="handleSearch"
        >
          <el-option label="在用" :value="1" />
          <el-option label="闲置" :value="2" />
          <el-option label="已处理" :value="3" />
        </el-select>
        <el-input
          v-model="tag"
          placeholder="标签"
          clearable
          style="width: 120px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-button @click="handleSearch">查询</el-button>
      </div>

      <el-table v-loading="loading" :data="list" stripe max-height="calc(100vh - 300px)">
        <el-table-column prop="name" label="物品名称" min-width="150">
          <template #default="{ row }">
            <div>{{ row.name }}</div>
            <div v-if="row.tags" class="item-tags">{{ row.tags }}</div>
          </template>
        </el-table-column>
        <el-table-column label="位置" min-width="160">
          <template #default="{ row }">{{ locationPath(row.locationId) }}</template>
        </el-table-column>
        <el-table-column label="分类" width="110">
          <template #default="{ row }">{{ translate(DICT.HOME_ITEM_CATEGORY, row.category) }}</template>
        </el-table-column>
        <el-table-column label="数量" width="90">
          <template #default="{ row }">{{ row.quantity ?? 1 }} {{ row.unit ?? '' }}</template>
        </el-table-column>
        <el-table-column prop="brandModel" label="品牌型号" min-width="140" />
        <el-table-column label="价格" width="100">
          <template #default="{ row }">{{ formatMoney(row.price) }}</template>
        </el-table-column>
        <el-table-column label="购买日期" width="110">
          <template #default="{ row }">{{ formatDate(row.purchaseDate) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="statusInfo(row.status).type" size="small">
              {{ statusInfo(row.status).label }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="照片" width="100">
          <template #default="{ row }">
            <div v-if="row.photoUrls?.length" class="photo-preview">
              <el-image
                :src="row.photoUrls[0]"
                fit="cover"
                class="photo-preview__image"
                :preview-src-list="row.photoUrls"
                preview-teleported
              />
              <span v-if="row.photoUrls.length > 1" class="photo-preview__more">
                +{{ row.photoUrls.length - 1 }}
              </span>
            </div>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openItemForm(row)">编辑</el-button>
            <el-button link type="danger" @click="removeItem(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        class="pagination"
        background
        layout="total, sizes, prev, pager, next"
        :total="total"
        :current-page="page"
        :page-size="size"
        :page-sizes="[10, 20, 50]"
        @current-change="handlePageChange"
        @size-change="handleSizeChange"
      />
    </el-card>

    <el-dialog
      v-model="locationDialogVisible"
      :title="locationEditingId ? '编辑位置' : '新增位置'"
      width="520px"
      destroy-on-close
    >
      <el-form ref="locationFormRef" :model="locationForm" :rules="locationRules" label-width="90px">
        <el-form-item label="位置名称" prop="name">
          <el-input v-model="locationForm.name" placeholder="例如：主卧衣柜第二层" />
        </el-form-item>
        <el-form-item label="上级位置">
          <el-select
            v-model="locationForm.parentId"
            placeholder="不选则为一级位置"
            style="width: 100%"
            clearable
            filterable
          >
            <el-option
              v-for="option in parentOptions"
              :key="option.id"
              :label="locationPath(option.id)"
              :value="option.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="位置类型">
          <el-select v-model="locationForm.type" placeholder="请选择" style="width: 100%" clearable>
            <el-option
              v-for="option in locationTypeOptions"
              :key="option.id"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="排序号">
          <el-input-number v-model="locationForm.sortOrder" :min="0" :max="9999" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="locationForm.remark" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="locationDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveLocation">保存</el-button>
      </template>
    </el-dialog>

    <ItemFormDialog
      v-model="itemDialogVisible"
      :item-id="editingItemId"
      :locations="locations"
      :category-options="categoryOptions"
      :unit-options="unitOptions"
      :default-location-id="defaultLocationId"
      @saved="onItemSaved"
    />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables.scss' as *;

.home-page {
  --el-color-primary: #4f6ef7;
  display: flex;
  gap: 16px;
  align-items: flex-start;
}

.location-card {
  width: 260px;
  flex-shrink: 0;
}

.item-card {
  flex: 1;
  min-width: 0;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;

  &__hint {
    color: $text-secondary;
    font-size: 13px;
  }
}

.all-locations {
  padding: 8px 12px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
  color: $text-color;

  &:hover {
    background: $primary-light;
  }

  &.is-active {
    background: $primary-light;
    color: $primary-color;
  }
}

.tree-node {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding-right: 8px;

  &__count {
    color: $text-secondary;
    font-size: 12px;
  }
}

.location-actions {
  display: flex;
  gap: 8px;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid $border-color;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 14px;
}

.item-tags {
  color: $text-secondary;
  font-size: 12px;
}

.photo-preview {
  position: relative;
  width: 44px;
  height: 44px;

  &__image {
    width: 44px;
    height: 44px;
    border-radius: 4px;
  }

  &__more {
    position: absolute;
    right: -4px;
    bottom: -4px;
    padding: 0 3px;
    border-radius: 8px;
    background: rgba(0, 0, 0, 0.6);
    color: #fff;
    font-size: 10px;
  }
}

.muted {
  color: $text-secondary;
}

.pagination {
  margin-top: 16px;
  justify-content: flex-end;
}
</style>
