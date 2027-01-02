<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Film, Refresh, Search, Star } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import {
  getMediaLibrary, getThumbnailUrl, refreshMediaLibrary, setCoverAt,
  type MediaLibraryVo, type MediaTitleVo,
} from '@/api/media'
import { formatDuration, formatSize, useMediaProgress } from '@/composables/useMediaProgress'
import { scoreToStars, useMediaRatings } from '@/composables/useMediaRatings'
import MediaRatingDialog from './components/MediaRatingDialog.vue'

const router = useRouter()
const { fetch, get, remove } = useMediaProgress()
const { fetch: fetchRatings, get: getRating } = useMediaRatings()

const ratingDialog = ref(false)
const ratingTarget = ref<MediaTitleVo | null>(null)

const library = ref<MediaLibraryVo | null>(null)
const loading = ref(false)
const keyword = ref('')

// 封面状态：已加载 / 加载失败，用于渐变底色与胶片图标的平滑回退
const loadedThumbs = ref<Set<string>>(new Set())
const failedThumbs = ref<Set<string>>(new Set())

// 封面截帧时间点由后端 media_title.cover_at 持久化，随影视库清单一起返回
const gradients = [
  'linear-gradient(135deg, #4f6ef7 0%, #7b5cf0 100%)',
  'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)',
  'linear-gradient(135deg, #f97316 0%, #ef4444 100%)',
  'linear-gradient(135deg, #10b981 0%, #059669 100%)',
  'linear-gradient(135deg, #8b5cf6 0%, #d946ef 100%)',
  'linear-gradient(135deg, #334155 0%, #64748b 100%)',
  'linear-gradient(135deg, #f59e0b 0%, #f97316 100%)',
  'linear-gradient(135deg, #06b6d4 0%, #3b82f6 100%)',
]

function coverStyle(title: MediaTitleVo) {
  let hash = 0
  for (const ch of title.name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return { background: gradients[hash % gradients.length] }
}

const filteredTitles = computed(() => {
  const titles = library.value?.titles ?? []
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return titles
  return titles.filter((t) => t.name.toLowerCase().includes(kw)
    || t.episodes.some((e) => e.title.toLowerCase().includes(kw)))
})

async function load(showMessage = false, rescan = false) {
  loading.value = true
  try {
    // 常规查询读 Redis/MySQL 缓存；重新扫描才会遍历电影目录并回写数据库
    library.value = rescan ? await refreshMediaLibrary() : await getMediaLibrary()
    if (showMessage) ElMessage.success(rescan ? '目录扫描完成，已写入数据库' : '查询完成')
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '读取影视库失败')
  } finally {
    loading.value = false
  }
}

function open(title: MediaTitleVo) {
  const last = get(title.id)
  router.push({
    name: 'MediaPlay',
    params: { titleId: title.id },
    query: last?.episodeId ? { ep: last.episodeId } : {},
  })
}

function clearProgress(title: MediaTitleVo, event: Event) {
  event.stopPropagation()
  remove(title.id)
  ElMessage.success('已清除观看进度')
}

function openRating(title: MediaTitleVo, event: Event) {
  event.stopPropagation()
  ratingTarget.value = title
  ratingDialog.value = true
}

/** 剧集取第一集的画面作为整部剧的封面 */
function thumbId(title: MediaTitleVo) {
  return title.episodes[0]?.id ?? title.id
}

function thumbUrl(title: MediaTitleVo) {
  return getThumbnailUrl(thumbId(title), title.coverAt ?? undefined)
}

function addTo(set: typeof loadedThumbs, id: string) {
  const next = new Set(set.value)
  next.add(id)
  set.value = next
}

function removeFrom(set: typeof loadedThumbs, id: string) {
  const next = new Set(set.value)
  next.delete(id)
  set.value = next
}

function onThumbLoad(id: string) {
  addTo(loadedThumbs, id)
  removeFrom(failedThumbs, id)
}

function onThumbFail(id: string) {
  addTo(failedThumbs, id)
  removeFrom(loadedThumbs, id)
}

/** 随机换一帧电影画面做封面（60~600 秒之间），时间点落库 */
async function changeThumb(title: MediaTitleVo, event: Event) {
  event.stopPropagation()
  const id = thumbId(title)
  const at = Math.floor(60 + Math.random() * 540)
  try {
    await setCoverAt(title.id, at)
    if (library.value) {
      library.value = {
        ...library.value,
        titles: library.value.titles.map((t) => (t.id === title.id ? { ...t, coverAt: at } : t)),
      }
    }
    removeFrom(failedThumbs, id)
    removeFrom(loadedThumbs, id)
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : '保存封面时间点失败')
  }
}

onMounted(async () => {
  await Promise.all([fetch(), fetchRatings()])
  await load()
})
</script>

<template>
  <div class="media-library" v-loading="loading">
    <el-card>
      <div class="media-library__head">
        <div class="media-library__title">
          <el-icon :size="20"><Film /></el-icon>
          <span>本地影视</span>
          <span v-if="library" class="stat">
            {{ library.titleCount }} 部影片 · {{ library.videoCount }} 个视频 · {{ formatSize(library.totalSize) }}
          </span>
        </div>
        <div class="media-library__actions">
          <el-input v-model="keyword" placeholder="搜索片名" clearable style="width: 200px" :prefix-icon="Search" />
          <el-button :icon="Refresh" @click="load(true, true)">重新扫描</el-button>
          <el-button type="primary" :icon="Search" @click="load(true)">查询</el-button>
        </div>
      </div>

      <div v-if="library" class="media-library__root">
        目录：<code>{{ library.root }}</code>
        <el-tag v-if="!library.ffmpegAvailable" type="warning" size="small" style="margin-left: 10px">
          ffmpeg 未就绪，MKV 等格式无法播放
        </el-tag>
      </div>

      <el-empty v-if="library && filteredTitles.length === 0" description="没有匹配的影片" />

      <div class="movie-grid">
        <div v-for="title in filteredTitles" :key="title.id" class="movie-card" @click="open(title)">
          <div class="movie-card__cover" :style="coverStyle(title)">
            <img
              v-if="!failedThumbs.has(thumbId(title))"
              :src="thumbUrl(title)"
              class="movie-card__poster"
              :class="{ 'is-loaded': loadedThumbs.has(thumbId(title)) }"
              loading="lazy"
              alt=""
              @load="onThumbLoad(thumbId(title))"
              @error="onThumbFail(thumbId(title))" />
            <template v-if="!loadedThumbs.has(thumbId(title))">
              <el-icon :size="34" class="movie-card__icon"><Film /></el-icon>
              <span class="movie-card__cover-name">{{ title.name }}</span>
            </template>
            <div v-if="loadedThumbs.has(thumbId(title))" class="movie-card__shade"></div>
            <span v-if="loadedThumbs.has(thumbId(title))" class="movie-card__cover-name movie-card__cover-name--bottom">
              {{ title.name }}
            </span>
            <span class="movie-card__tag">{{ title.type === 'series' ? `剧集 · ${title.episodeCount} 集` : '电影' }}</span>
            <button class="movie-card__change" title="换一帧封面" @click="changeThumb(title, $event)">
              <el-icon :size="14"><Refresh /></el-icon>
            </button>
          </div>
          <div class="movie-card__body">
            <div class="movie-card__name" :title="title.name">{{ title.name }}</div>
            <div class="movie-card__sub">
              {{ title.type === 'series' ? `${title.episodeCount} 集` : title.episodes[0]?.extension?.toUpperCase() }}
              · {{ formatSize(title.totalSize) }}
            </div>
            <button class="movie-card__rating" :title="`给《${title.name}》评分`" @click="openRating(title, $event)">
              <template v-if="getRating(title.id)?.count">
                <span class="movie-card__rating-score">{{ getRating(title.id)?.average.toFixed(1) }}</span>
                <el-rate
                  :model-value="scoreToStars(getRating(title.id)?.average ?? 0)"
                  :max="5" allow-half disabled size="small" text-color="#ffac2d" />
                <span class="movie-card__rating-count">{{ getRating(title.id)?.count }} 人</span>
              </template>
              <template v-else>
                <el-icon :size="13"><Star /></el-icon>
                <span>去评分</span>
              </template>
              <span v-if="getRating(title.id)?.myScore" class="movie-card__mine">
                我 {{ getRating(title.id)?.myScore }} 分
              </span>
            </button>
            <div v-if="get(title.id)" class="movie-card__progress">
              <div class="movie-card__progress-text">
                <span>看到 {{ get(title.id)?.episodeTitle }} · {{ formatDuration(get(title.id)?.time ?? 0) }}</span>
                <el-icon class="clear-btn" title="清除进度" @click="clearProgress(title, $event)"><Refresh /></el-icon>
              </div>
              <el-progress
                :percentage="Math.min(100, Math.round(((get(title.id)?.time ?? 0) / (get(title.id)?.duration || 1)) * 100))"
                :show-text="false" :stroke-width="4" />
            </div>
            <div v-else class="movie-card__unwatched">尚未观看</div>
          </div>
        </div>
      </div>
    </el-card>

    <MediaRatingDialog
      v-model="ratingDialog"
      :title-id="ratingTarget?.id ?? ''"
      :title-name="ratingTarget?.name" />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables.scss' as *;

.media-library {
  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  &__title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 16px;
    font-weight: 600;
    color: $text-color;

    .stat {
      margin-left: 8px;
      font-size: 12px;
      font-weight: 400;
      color: $text-secondary;
    }
  }

  &__actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  &__root {
    margin: 12px 0 18px;
    font-size: 12px;
    color: $text-secondary;

    code {
      background: $bg-color;
      padding: 2px 6px;
      border-radius: 4px;
      color: $text-color;
    }
  }
}

.movie-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 16px;
}

.movie-card {
  border: 1px solid $border-color;
  border-radius: $radius;
  overflow: hidden;
  cursor: pointer;
  background: $card-bg;
  transition: transform $transition, box-shadow $transition;

  &:hover {
    transform: translateY(-3px);
    box-shadow: 0 8px 20px rgba(17, 24, 39, 0.1);

    .movie-card__cover-name {
      opacity: 1;
    }
  }

  &__cover {
    position: relative;
    height: 128px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    color: #fff;
    padding: 12px;
    text-align: center;
  }

  &__icon {
    opacity: 0.85;
    z-index: 1;
  }

  &__poster {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 0.3s ease;
    z-index: 0;

    &.is-loaded {
      opacity: 1;
    }
  }

  &__shade {
    position: absolute;
    inset: 0;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.72), rgba(0, 0, 0, 0.05) 60%, transparent);
    z-index: 1;
    pointer-events: none;
  }

  &__cover-name {
    position: relative;
    z-index: 1;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.3;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.92;

    &--bottom {
      position: absolute;
      left: 10px;
      right: 10px;
      bottom: 9px;
      text-align: left;
      color: #fff;
      opacity: 1;
      z-index: 2;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
    }
  }

  &__tag {
    position: absolute;
    top: 8px;
    right: 8px;
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.28);
    backdrop-filter: blur(4px);
    z-index: 2;
  }

  &__change {
    position: absolute;
    top: 8px;
    left: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 50%;
    color: #fff;
    background: rgba(0, 0, 0, 0.35);
    cursor: pointer;
    opacity: 0;
    transition: opacity $transition, background $transition;
    z-index: 2;

    &:hover {
      background: $primary-color;
    }
  }

  &:hover .movie-card__change {
    opacity: 1;
  }

  &__body {
    padding: 10px 12px 12px;
  }

  &__name {
    font-size: 14px;
    font-weight: 600;
    color: $text-color;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__sub {
    margin-top: 4px;
    font-size: 12px;
    color: $text-secondary;
  }

  &__rating {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    margin-top: 7px;
    padding: 0;
    border: none;
    background: transparent;
    font-size: 12px;
    color: $text-secondary;
    cursor: pointer;

    &:hover {
      color: #ffac2d;
    }
  }

  &__rating-score {
    font-size: 15px;
    font-weight: 700;
    line-height: 1;
    color: #ffac2d;
  }

  &__rating-count {
    font-size: 11px;
    color: $text-secondary;
  }

  &__mine {
    margin-left: auto;
    font-size: 11px;
    color: $primary-color;
    white-space: nowrap;
  }

  &__progress {
    margin-top: 10px;

    &-text {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: $primary-color;
      margin-bottom: 5px;
    }
  }

  &__unwatched {
    margin-top: 10px;
    font-size: 11px;
    color: #9ca3af;
  }
}

.clear-btn {
  cursor: pointer;
  color: $text-secondary;

  &:hover {
    color: $primary-color;
  }
}
</style>
