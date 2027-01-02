<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Film, StarFilled, VideoPlay } from '@element-plus/icons-vue'
import Hls from 'hls.js'
import { ElMessage } from 'element-plus'
import {
  getDirectUrl, getHlsUrl, getMediaInfo, getMediaLibrary, getSubtitleUrl,
  type MediaEpisodeVo, type MediaInfoVo, type MediaQuality, type MediaTitleVo, type MediaTrackVo,
} from '@/api/media'
import { formatDuration, formatSize, useMediaProgress } from '@/composables/useMediaProgress'
import { scoreToStars, useMediaRatings } from '@/composables/useMediaRatings'
import MediaRatingDialog from './components/MediaRatingDialog.vue'

const route = useRoute()
const router = useRouter()
const { fetch, get, getEpisodeTime, save, setPreference } = useMediaProgress()
const { fetch: fetchRatings, get: getRating } = useMediaRatings()

const ratingDialog = ref(false)

const titleId = computed(() => String(route.params.titleId ?? ''))
const title = ref<MediaTitleVo | null>(null)
const currentEpisode = ref<MediaEpisodeVo | null>(null)
const info = ref<MediaInfoVo | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const quality = ref<MediaQuality>('auto')
const autoNext = ref(true)
const errorMsg = ref('')
const loading = ref(false)
const restoring = ref(false)
const needUserPlay = ref(false)

const qualityOptions: { label: string; value: MediaQuality }[] = [
  { label: '自动（推荐）', value: 'auto' },
  { label: '原画质', value: 'original' },
  { label: '1080P', value: '1080p' },
  { label: '720P（更流畅）', value: '720p' },
]

// 轨道偏好用同类轨道的相对序号，跨集通用，落 MySQL 并缓存到 Redis
const audioOrdinal = ref(-1)
const subtitleOrdinal = ref(-1)

const audioTracks = computed<MediaTrackVo[]>(() => info.value?.audioTracks ?? [])
const subtitleTracks = computed<MediaTrackVo[]>(() => info.value?.subtitleTracks ?? [])
const audioOptions = computed(() => [
  { label: '默认音轨', value: -1 },
  ...audioTracks.value.map((t) => ({ label: t.label, value: t.ordinal })),
])
const subtitleOptions = computed(() => [
  { label: '关闭字幕', value: -1 },
  ...subtitleTracks.value.map((t) => ({ label: t.label, value: t.ordinal })),
])
const selectedAudio = computed(() => audioTracks.value.find((t) => t.ordinal === audioOrdinal.value) ?? null)
const selectedSubtitle = computed(() => subtitleTracks.value.find((t) => t.ordinal === subtitleOrdinal.value) ?? null)
/** 传给后端的 ffprobe 绝对流索引 */
const audioStreamIndex = computed(() => selectedAudio.value?.index ?? -1)
const burnSubtitleIndex = computed(() =>
  selectedSubtitle.value?.mode === 'burn' ? selectedSubtitle.value.index : -1)
const externalSubtitle = computed(() =>
  selectedSubtitle.value?.mode === 'external' ? selectedSubtitle.value : null)
const externalSubtitleUrl = computed(() =>
  externalSubtitle.value && currentEpisode.value
    ? getSubtitleUrl(currentEpisode.value.id, externalSubtitle.value.index) : '')

/** 多音轨或需烧录图形字幕时必须走 HLS；外挂 WebVTT 在直连模式下也能用 <track> 挂载 */
const useDirect = computed(() => !!info.value?.nativePlayable
  && audioTracks.value.length <= 1 && burnSubtitleIndex.value < 0)
const mode = computed(() => {
  if (useDirect.value) return '原生直连'
  return burnSubtitleIndex.value >= 0 ? 'HLS 转码（字幕烧录）' : 'HLS 实时转码'
})
const currentIndex = computed(() =>
  title.value?.episodes.findIndex((e) => e.id === currentEpisode.value?.id) ?? -1)
const nextEpisode = computed(() =>
  currentIndex.value >= 0 ? title.value?.episodes[currentIndex.value + 1] ?? null : null)

let hls: Hls | null = null
let lastSaveAt = 0
let networkErrors = 0
/** 当前播放源实际使用的烧录字幕索引，用于判断切换字幕时是否需要重建播放源 */
let activeBurnIndex = -1

onMounted(async () => {
  // 先装载服务端进度、轨道偏好与评分，再决定断点续播的集数与时间点
  await Promise.all([fetch(), fetchRatings()])
  const saved = get(titleId.value)
  audioOrdinal.value = saved?.audioIndex ?? -1
  subtitleOrdinal.value = saved?.subtitleIndex ?? -1
  // 按影片/剧集恢复上次选择的清晰度；没调过就是自动（推荐）
  quality.value = saved?.quality ?? 'auto'
  try {
    const library = await getMediaLibrary()
    title.value = library.titles.find((t) => t.id === titleId.value) ?? null
    if (!title.value) {
      errorMsg.value = '影片不存在或已被移出电影目录'
      return
    }
    const last = get(titleId.value)
    const requestedId = route.query.ep ? String(route.query.ep) : last?.episodeId
    const episode = title.value.episodes.find((e) => e.id === requestedId) ?? title.value.episodes[0]
    if (episode) await playEpisode(episode)
  } catch (e) {
    errorMsg.value = e instanceof Error ? e.message : '读取影视库失败'
  }
})

onBeforeUnmount(() => {
  persistCurrentTime()
  destroyPlayer()
})

// ---------------------------------------------------------------- 播放控制

async function playEpisode(episode: MediaEpisodeVo) {
  destroyPlayer()
  currentEpisode.value = episode
  info.value = null
  errorMsg.value = ''
  networkErrors = 0
  loading.value = true
  router.replace({ name: 'MediaPlay', params: { titleId: titleId.value }, query: { ep: episode.id } })
  try {
    info.value = await getMediaInfo(episode.id)
    await attachSource()
  } catch (e) {
    errorMsg.value = e instanceof Error ? e.message : '读取视频信息失败'
  } finally {
    loading.value = false
  }
}

function attachSource() {
  const video = videoRef.value
  const episode = currentEpisode.value
  const mediaInfo = info.value
  if (!video || !episode || !mediaInfo) return Promise.resolve()

  activeBurnIndex = burnSubtitleIndex.value
  const resumeAt = getEpisodeTime(titleId.value, episode.id)
  restoring.value = resumeAt > 5
  return new Promise<void>((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      restoring.value = false
      resolve()
    }
    const onMetadata = () => {
      if (resumeAt > 5 && resumeAt < (mediaInfo.durationSeconds || Infinity) - 3) {
        try {
          video.currentTime = resumeAt
          ElMessage.success(`已从 ${formatDuration(resumeAt)} 继续播放`)
        } catch {
          // 部分容器在元数据刚就绪时不允许 seek，忽略即可
        }
      }
      finish()
    }
    video.addEventListener('loadedmetadata', onMetadata, { once: true })
    // 转码较慢时给一个兜底，避免加载状态一直挂着
    window.setTimeout(finish, 15000)

    if (useDirect.value) {
      video.src = getDirectUrl(episode.id)
      tryPlay(video)
    } else if (Hls.isSupported()) {
      hls = new Hls({
        maxBufferLength: 20,
        maxMaxBufferLength: 40,
        backBufferLength: 30,
        enableWorker: true,
      })
      hls.loadSource(getHlsUrl(episode.id, quality.value, audioStreamIndex.value, burnSubtitleIndex.value))
      hls.attachMedia(video)
      hls.on(Hls.Events.MANIFEST_PARSED, () => tryPlay(video))
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls?.recoverMediaError()
        } else if (data.type === Hls.ErrorTypes.NETWORK_ERROR && ++networkErrors <= 3) {
          hls?.startLoad()
        } else {
          errorMsg.value = `播放失败（${data.details}），可尝试切换清晰度或检查后端 ffmpeg 日志`
          finish()
        }
      })
    } else {
      errorMsg.value = '当前浏览器不支持 HLS 播放，请使用 Chrome / Edge / Safari'
      finish()
    }
  })
}

function tryPlay(video: HTMLVideoElement) {
  video.play().then(() => {
    needUserPlay.value = false
  }).catch(() => {
    // 浏览器自动播放策略可能要求用户手动点击，显示遮罩引导用户
    needUserPlay.value = true
  })
}

function userPlay() {
  const video = videoRef.value
  if (!video) return
  tryPlay(video)
}

function destroyPlayer() {
  needUserPlay.value = false
  if (hls) {
    hls.destroy()
    hls = null
  }
  const video = videoRef.value
  if (video) {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

function reloadSource() {
  if (!currentEpisode.value) return
  persistCurrentTime()
  destroyPlayer()
  attachSource()
}

/** 调整清晰度后立即按条目落库，下次打开本影片/剧集自动沿用 */
function changeQuality() {
  setPreference(titleId.value, audioOrdinal.value, subtitleOrdinal.value, quality.value)
  reloadSource()
}

/** 音轨在视频流里，切换必须重建播放源 */
function changeAudio() {
  setPreference(titleId.value, audioOrdinal.value, subtitleOrdinal.value, quality.value)
  reloadSource()
}

/**
 * 外挂字幕切换只需换 <track>，不打断播放；
 * 涉及烧录字幕或直连/HLS 模式变化时重建播放源，否则画面里会残留已烧录的字幕。
 */
function changeSubtitle() {
  setPreference(titleId.value, audioOrdinal.value, subtitleOrdinal.value, quality.value)
  if (burnSubtitleIndex.value !== activeBurnIndex) reloadSource()
}

function onTimeUpdate() {
  const now = Date.now()
  if (now - lastSaveAt < 3000) return
  lastSaveAt = now
  persistCurrentTime()
}

function persistCurrentTime() {
  const video = videoRef.value
  const episode = currentEpisode.value
  if (!video || !episode || !Number.isFinite(video.currentTime) || video.currentTime <= 0) return
  save(titleId.value, {
    episodeId: episode.id,
    episodeTitle: episode.title,
    time: video.currentTime,
    duration: Number.isFinite(video.duration) ? video.duration : info.value?.durationSeconds ?? 0,
  })
}

function onEnded() {
  const video = videoRef.value
  const episode = currentEpisode.value
  if (video && episode) {
    // 标为已看完，并把「看到第几集」推进到下一集
    save(titleId.value, {
      episodeId: episode.id,
      episodeTitle: episode.title,
      time: video.duration || info.value?.durationSeconds || 0,
      duration: video.duration || info.value?.durationSeconds || 0,
    })
  }
  if (autoNext.value && nextEpisode.value) {
    ElMessage.info(`即将播放 ${nextEpisode.value.title}`)
    playEpisode(nextEpisode.value)
  }
}

function goBack() {
  persistCurrentTime()
  router.push({ name: 'Media' })
}
</script>

<template>
  <div class="media-play">
    <div class="media-play__head">
      <div class="media-play__left">
        <el-button :icon="ArrowLeft" @click="goBack">返回</el-button>
        <span class="media-play__name">{{ title?.name ?? '本地影视' }}</span>
        <el-tag v-if="title?.type === 'series'" size="small" type="info">{{ title.episodeCount }} 集</el-tag>
      </div>
      <div class="media-play__right">
        <el-select
          v-if="info && audioTracks.length > 1" v-model="audioOrdinal"
          style="width: 230px" placeholder="音轨" @change="changeAudio">
          <el-option v-for="opt in audioOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
        <el-select
          v-if="info && subtitleTracks.length" v-model="subtitleOrdinal"
          style="width: 250px" placeholder="字幕" @change="changeSubtitle">
          <el-option v-for="opt in subtitleOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
        <el-select v-model="quality" style="width: 150px" @change="changeQuality">
          <el-option v-for="opt in qualityOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
        <div v-if="title?.type === 'series'" class="auto-next">
          <span>自动下一集</span>
          <el-switch v-model="autoNext" />
        </div>
      </div>
    </div>

    <div class="play-layout">
      <div class="player-panel" v-loading="loading || restoring">
        <div class="player-panel__video">
          <video ref="videoRef" controls playsinline @timeupdate="onTimeUpdate" @pause="persistCurrentTime" @ended="onEnded">
            <track
              v-if="externalSubtitleUrl" :key="externalSubtitleUrl" kind="subtitles"
              :src="externalSubtitleUrl" :srclang="externalSubtitle?.language || 'zh'"
              :label="externalSubtitle?.label" default />
          </video>
          <div v-if="needUserPlay" class="play-mask" @click="userPlay">
            <el-icon :size="46"><VideoPlay /></el-icon>
            <span>点击播放</span>
          </div>
        </div>
        <el-alert v-if="errorMsg" :title="errorMsg" type="error" show-icon :closable="false" />
        <div v-if="currentEpisode && info" class="player-panel__meta">
          <div class="player-panel__now">
            <el-icon><Film /></el-icon>
            <strong>{{ currentEpisode.title }}</strong>
            <span v-if="title?.type === 'series'">第 {{ currentIndex + 1 }} / {{ title.episodeCount }} 集</span>
          </div>
          <div class="player-panel__rating">
            <template v-if="getRating(titleId)?.count">
              <span class="player-panel__rating-score">{{ getRating(titleId)?.average.toFixed(1) }}</span>
              <el-rate
                :model-value="scoreToStars(getRating(titleId)?.average ?? 0)"
                :max="5" allow-half disabled size="small" text-color="#ffac2d" />
              <span>{{ getRating(titleId)?.count }} 人评分</span>
            </template>
            <span v-else class="player-panel__rating-empty">暂无评分</span>
            <span v-if="getRating(titleId)?.myScore" class="player-panel__rating-mine">
              我 {{ getRating(titleId)?.myScore }} 分
            </span>
            <el-button size="small" :icon="StarFilled" @click="ratingDialog = true">
              {{ getRating(titleId)?.myScore ? '修改评分' : '去评分' }}
            </el-button>
          </div>
          <div class="player-panel__tech">
            <el-tag size="small" :type="useDirect ? 'success' : 'warning'">{{ mode }}</el-tag>
            <el-tag v-if="selectedAudio" size="small" type="info">音轨 #{{ selectedAudio.ordinal + 1 }}</el-tag>
            <el-tag v-if="selectedSubtitle" size="small" type="info">
              字幕 {{ selectedSubtitle.mode === 'burn' ? '内嵌烧录' : '外挂' }}
            </el-tag>
            <span>{{ info.videoCodec || '未知' }} / {{ selectedAudio?.codec || info.audioCodec || '无音轨' }}</span>
            <span v-if="info.width">{{ info.width }}×{{ info.height }}</span>
            <span>{{ formatDuration(info.durationSeconds) }}</span>
            <span>{{ formatSize(info.size) }}</span>
            <span class="path" :title="currentEpisode.relativePath">{{ currentEpisode.fileName }}</span>
          </div>
        </div>
      </div>

      <aside v-if="title?.type === 'series'" class="episode-panel">
        <div class="episode-panel__head">选集（{{ title.episodeCount }}）</div>
        <div class="episode-panel__list">
          <button
            v-for="ep in title.episodes" :key="ep.id"
            class="episode-item" :class="{ 'is-active': ep.id === currentEpisode?.id }"
            @click="playEpisode(ep)">
            <span class="episode-item__title" :title="ep.title">{{ ep.title }}</span>
            <span class="episode-item__ext">{{ ep.extension.toUpperCase() }}</span>
            <span v-if="getEpisodeTime(title.id, ep.id) > 0" class="episode-item__dot" />
          </button>
        </div>
      </aside>
    </div>

    <MediaRatingDialog v-model="ratingDialog" :title-id="titleId" :title-name="title?.name" />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables.scss' as *;

.media-play {
  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    background: $card-bg;
    border: 1px solid $border-color;
    border-radius: $radius;
    padding: 10px 14px;
    margin-bottom: 14px;
  }

  &__left, &__right {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  &__name {
    font-size: 16px;
    font-weight: 600;
    color: $text-color;
  }
}

.auto-next {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: $text-secondary;
}

.play-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 230px;
  gap: 14px;
  align-items: start;
}

.player-panel {
  min-width: 0;

  &__video {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    background: #000;
    border-radius: $radius;
    overflow: hidden;

    video {
      width: 100%;
      height: 100%;
      display: block;
      background: #000;
    }
  }

  .play-mask {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: #fff;
    background: rgba(0, 0, 0, 0.45);
    cursor: pointer;
    font-size: 14px;

    &:hover {
      background: rgba(0, 0, 0, 0.6);
    }
  }

  &__meta {
    margin-top: 12px;
    background: $card-bg;
    border: 1px solid $border-color;
    border-radius: $radius;
    padding: 12px 14px;
  }

  &__now {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    color: $text-color;

    span {
      font-size: 12px;
      color: $text-secondary;
    }
  }

  &__rating {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 10px;
    padding: 8px 0;
    border-bottom: 1px solid $border-color;
    font-size: 12px;
    color: $text-secondary;

    .el-button {
      margin-left: auto;
    }
  }

  &__rating-score {
    font-size: 20px;
    font-weight: 700;
    line-height: 1;
    color: #ffac2d;
  }

  &__rating-mine {
    color: $primary-color;
    font-weight: 600;
  }

  &__rating-empty {
    color: $text-secondary;
  }

  &__tech {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 10px;
    font-size: 12px;
    color: $text-secondary;

    .path {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  :deep(.el-alert) {
    margin-top: 12px;
  }
}

.episode-panel {
  background: $card-bg;
  border: 1px solid $border-color;
  border-radius: $radius;
  overflow: hidden;

  &__head {
    padding: 12px 14px;
    font-size: 14px;
    font-weight: 600;
    border-bottom: 1px solid $border-color;
  }

  &__list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
    gap: 6px;
    padding: 12px;
    max-height: calc(100vh - 180px);
    overflow-y: auto;
  }
}

.episode-item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-height: 44px;
  padding: 4px;
  border: 1px solid $border-color;
  border-radius: 4px;
  background: #fff;
  color: $text-color;
  cursor: pointer;
  transition: all $transition;

  &:hover {
    border-color: $primary-color;
    color: $primary-color;
  }

  &.is-active {
    background: $primary-color;
    border-color: $primary-color;
    color: #fff;
  }

  &__title {
    font-size: 12px;
    font-weight: 600;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__ext {
    font-size: 10px;
    opacity: 0.65;
  }

  &__dot {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #10b981;
  }
}

@media (max-width: 1100px) {
  .play-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .episode-panel__list {
    max-height: 240px;
  }
}
</style>
