<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getMediaRatingDetail, type MediaRatingDetailVo } from '@/api/media'
import { RATING_TEXTS, scoreToStars, starsToScore, useMediaRatings } from '@/composables/useMediaRatings'

const props = defineProps<{
  modelValue: boolean
  titleId: string
  titleName?: string
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'saved', detail: MediaRatingDetailVo): void
}>()

const { save, remove } = useMediaRatings()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const detail = ref<MediaRatingDetailVo | null>(null)
const stars = ref(0)
const comment = ref('')
const loading = ref(false)
const saving = ref(false)

const starLabels = ['5 星', '4 星', '3 星', '2 星', '1 星']
const averageStars = computed(() => detail.value ? scoreToStars(detail.value.average) : 0)
const distributionRows = computed(() => (detail.value?.distribution ?? [0, 0, 0, 0, 0])
  .map((count, i) => ({
    label: starLabels[i],
    count,
    percent: detail.value?.count ? Math.round((count / detail.value.count) * 100) : 0,
  })))
const comments = computed(() => (detail.value?.entries ?? []).filter((e) => e.comment))

watch(() => [props.modelValue, props.titleId], () => {
  if (props.modelValue && props.titleId) void load()
}, { immediate: true })

async function load() {
  loading.value = true
  try {
    const data = await getMediaRatingDetail(props.titleId)
    detail.value = data
    stars.value = data.myScore ? scoreToStars(data.myScore) : 0
    comment.value = data.myComment ?? ''
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '读取评分失败')
  } finally {
    loading.value = false
  }
}

async function submit() {
  const score = starsToScore(stars.value)
  if (score < 1) {
    ElMessage.warning('请先选择星级')
    return
  }
  saving.value = true
  try {
    const data = await save(props.titleId, score, comment.value)
    detail.value = data
    emit('saved', data)
    ElMessage.success('评分已保存')
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '保存评分失败')
  } finally {
    saving.value = false
  }
}

async function cancelRating() {
  saving.value = true
  try {
    await remove(props.titleId)
    stars.value = 0
    comment.value = ''
    await load()
    ElMessage.success('已取消评分')
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '取消评分失败')
  } finally {
    saving.value = false
  }
}

function formatTime(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', { hour12: false })
}
</script>

<template>
  <el-dialog v-model="visible" :title="`评分 · ${titleName || '本地影视'}`" width="560px" destroy-on-close>
    <div v-loading="loading" class="rating-dialog">
      <div class="rating-dialog__score">
        <div class="rating-dialog__average">
          <strong>{{ detail?.count ? detail.average.toFixed(1) : '—' }}</strong>
          <el-rate :model-value="averageStars" :max="5" allow-half disabled text-color="#ffac2d" />
          <span class="rating-dialog__count">{{ detail?.count ?? 0 }} 人评分</span>
        </div>
        <div class="rating-dialog__distribution">
          <div v-for="row in distributionRows" :key="row.label" class="rating-dialog__dist-row">
            <span>{{ row.label }}</span>
            <div class="rating-dialog__dist-track">
              <div class="rating-dialog__dist-bar" :style="{ width: `${row.percent}%` }" />
            </div>
            <span class="rating-dialog__dist-percent">{{ row.percent }}%</span>
          </div>
        </div>
      </div>

      <div class="rating-dialog__mine">
        <div class="rating-dialog__section-title">我的评分</div>
        <div class="rating-dialog__stars">
          <el-rate v-model="stars" :max="5" allow-half show-text :texts="RATING_TEXTS" text-color="#ffac2d" />
          <span class="rating-dialog__my-score">{{ stars ? `${starsToScore(stars)} 分` : '未评分' }}</span>
        </div>
        <el-input
          v-model="comment" type="textarea" :rows="3" maxlength="200" show-word-limit
          placeholder="写点短评（选填），说说这部片子怎么样" />
      </div>

      <div v-if="comments.length" class="rating-dialog__comments">
        <div class="rating-dialog__section-title">短评（{{ comments.length }}）</div>
        <div v-for="(item, i) in comments" :key="`${item.userKey}-${i}`" class="rating-dialog__comment">
          <div class="rating-dialog__comment-head">
            <span>{{ item.userKey }}</span>
            <el-rate :model-value="scoreToStars(item.score)" :max="5" allow-half disabled size="small" text-color="#ffac2d" />
            <span>{{ item.score }} 分</span>
            <span class="rating-dialog__time">{{ formatTime(item.updatedAt) }}</span>
          </div>
          <div class="rating-dialog__comment-body">{{ item.comment }}</div>
        </div>
      </div>
    </div>

    <template #footer>
      <el-button v-if="detail?.myScore" :loading="saving" @click="cancelRating">取消我的评分</el-button>
      <el-button @click="visible = false">关闭</el-button>
      <el-button type="primary" :loading="saving" :disabled="stars === 0" @click="submit">保存评分</el-button>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
@use '@/styles/variables.scss' as *;

.rating-dialog {
  &__score {
    display: flex;
    align-items: center;
    gap: 28px;
    padding: 4px 0 16px;
    border-bottom: 1px solid $border-color;
  }

  &__average {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 110px;

    strong {
      font-size: 38px;
      line-height: 1.1;
      font-weight: 700;
      color: #ffac2d;
    }
  }

  &__count {
    font-size: 12px;
    color: $text-secondary;
  }

  &__distribution {
    flex: 1;
    min-width: 0;
  }

  &__dist-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: $text-secondary;
    margin-bottom: 5px;

    > span:first-child {
      width: 30px;
      flex-shrink: 0;
    }
  }

  &__dist-track {
    flex: 1;
    height: 8px;
    border-radius: 4px;
    background: $bg-color;
    overflow: hidden;
  }

  &__dist-bar {
    height: 100%;
    border-radius: 4px;
    background: #ffac2d;
    transition: width $transition;
  }

  &__dist-percent {
    width: 34px;
    text-align: right;
    flex-shrink: 0;
  }

  &__mine {
    padding: 16px 0;
    border-bottom: 1px solid $border-color;
  }

  &__section-title {
    font-size: 13px;
    font-weight: 600;
    color: $text-color;
    margin-bottom: 10px;
  }

  &__stars {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 12px;
  }

  &__my-score {
    font-size: 13px;
    font-weight: 600;
    color: #ffac2d;
  }

  &__comments {
    padding-top: 16px;
  }

  &__comment {
    padding: 8px 0 10px;
    border-bottom: 1px dashed $border-color;

    &:last-child {
      border-bottom: none;
    }
  }

  &__comment-head {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: $text-secondary;
  }

  &__time {
    margin-left: auto;
  }

  &__comment-body {
    margin-top: 6px;
    font-size: 13px;
    line-height: 1.6;
    color: $text-color;
    white-space: pre-wrap;
    word-break: break-word;
  }
}
</style>
