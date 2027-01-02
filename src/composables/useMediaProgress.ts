import { ref } from 'vue'
import {
  deleteMediaProgress, getMediaProgress, saveMediaPreference, saveMediaProgress,
  type MediaProgressVo, type MediaQuality,
} from '@/api/media'

const STORAGE_KEY = 'k2-media-progress'

/** 单集的观看进度 */
export interface EpisodeProgress {
  time: number
  duration: number
}

/** 一部影片的观看进度：记住看到第几集，以及每一集各自看到第几分钟 */
export interface TitleProgress {
  episodeId: string
  episodeTitle: string
  time: number
  duration: number
  updatedAt: number
  episodeTimes: Record<string, EpisodeProgress>
  /** 音轨偏好（同类轨道相对序号，null 表示默认） */
  audioIndex: number | null
  /** 字幕偏好（同类轨道相对序号，null 表示关闭） */
  subtitleIndex: number | null
  /** 该影片/剧集上次选择的清晰度，null 表示自动（推荐） */
  quality: MediaQuality | null
}

type ProgressMap = Record<string, TitleProgress>

/** 模块级响应式状态，列表页与播放页共享；数据源为后端 MySQL + Redis 缓存 */
const progress = ref<ProgressMap>({})
let loaded = false

function toTitleProgress(vo: MediaProgressVo): TitleProgress {
  return {
    episodeId: vo.episodeId,
    episodeTitle: vo.episodeTitle,
    time: vo.time,
    duration: vo.duration,
    updatedAt: vo.updatedAt,
    episodeTimes: vo.episodeTimes ?? {},
    audioIndex: vo.audioIndex ?? null,
    subtitleIndex: vo.subtitleIndex ?? null,
    quality: normalizeQuality(vo.quality),
  }
}

/** 只接受后端约定的清晰度取值，防止旧数据/异常值导致下拉框无选中项 */
function normalizeQuality(value: MediaQuality | null | undefined): MediaQuality | null {
  return value === 'auto' || value === 'original' || value === '1080p' || value === '720p'
    ? value : null
}

function loadLocal(): ProgressMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as ProgressMap) : {}
  } catch {
    return {}
  }
}

/** 仅在后端不可用或写满时作为离线兜底，正常路径由 MySQL 持久化 */
function persistLocal() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress.value))
  } catch {
    // localStorage 写满或被禁用时静默降级，不影响播放
  }
}

export function useMediaProgress() {
  /** 从后端装载全部进度（Redis 优先），接口异常时回退到本地副本 */
  async function fetch() {
    if (loaded) return
    try {
      const map = await getMediaProgress()
      progress.value = Object.fromEntries(
        Object.entries(map).map(([titleId, vo]) => [titleId, toTitleProgress(vo)]),
      )
      persistLocal()
    } catch {
      progress.value = loadLocal()
    } finally {
      loaded = true
    }
  }

  function get(titleId: string): TitleProgress | undefined {
    return progress.value[titleId]
  }

  function getEpisodeTime(titleId: string, episodeId: string): number {
    const item = progress.value[titleId]?.episodeTimes?.[episodeId]
    return item?.time ?? 0
  }

  /** 乐观更新内存保证界面即时响应，异步落库（MySQL）并同步 Redis */
  function save(titleId: string, data: {
    episodeId: string
    episodeTitle: string
    time: number
    duration: number
  }) {
    const previous = progress.value[titleId]
    const episodeTimes: Record<string, EpisodeProgress> = { ...(previous?.episodeTimes ?? {}) }
    episodeTimes[data.episodeId] = { time: data.time, duration: data.duration }
    const next: TitleProgress = {
      episodeId: data.episodeId,
      episodeTitle: data.episodeTitle,
      time: data.time,
      duration: data.duration,
      updatedAt: Date.now(),
      episodeTimes,
      audioIndex: previous?.audioIndex ?? null,
      subtitleIndex: previous?.subtitleIndex ?? null,
      quality: previous?.quality ?? null,
    }
    progress.value = { ...progress.value, [titleId]: next }
    persistLocal()
    void saveMediaProgress(titleId, data).catch(() => {
      // 后端不可用时保留本地副本，下次 fetch 成功后再以服务端为准
    })
  }

  /** 乐观更新音轨/字幕/清晰度偏好并异步落库（MySQL + Redis），一次提交全部偏好 */
  function setPreference(
    titleId: string,
    audioIndex: number,
    subtitleIndex: number,
    quality: MediaQuality | null,
  ) {
    const previous = progress.value[titleId]
    const next: TitleProgress = {
      episodeId: previous?.episodeId ?? '',
      episodeTitle: previous?.episodeTitle ?? '',
      time: previous?.time ?? 0,
      duration: previous?.duration ?? 0,
      updatedAt: Date.now(),
      episodeTimes: previous?.episodeTimes ?? {},
      audioIndex,
      subtitleIndex,
      quality: normalizeQuality(quality),
    }
    progress.value = { ...progress.value, [titleId]: next }
    persistLocal()
    void saveMediaPreference(titleId, {
      audioIndex,
      subtitleIndex,
      quality: normalizeQuality(quality),
    }).catch(() => {})
  }

  function remove(titleId: string) {
    const next = { ...progress.value }
    delete next[titleId]
    progress.value = next
    persistLocal()
    void deleteMediaProgress(titleId).catch(() => {})
  }

  return { progress, fetch, get, getEpisodeTime, save, setPreference, remove }
}

/** 秒 -> 01:23:45 / 12:34 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00'
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

/** 字节 -> 人类可读 */
export function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '-'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`
}
