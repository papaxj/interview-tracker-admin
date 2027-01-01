import { ref } from 'vue'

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
}

type ProgressMap = Record<string, TitleProgress>

function load(): ProgressMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as ProgressMap) : {}
  } catch {
    return {}
  }
}

// 模块级响应式状态，列表页与播放页共享
const progress = ref<ProgressMap>(load())

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress.value))
  } catch {
    // localStorage 写满或被禁用时静默降级，不影响播放
  }
}

export function useMediaProgress() {
  function get(titleId: string): TitleProgress | undefined {
    return progress.value[titleId]
  }

  function getEpisodeTime(titleId: string, episodeId: string): number {
    const item = progress.value[titleId]?.episodeTimes?.[episodeId]
    return item?.time ?? 0
  }

  function save(titleId: string, data: {
    episodeId: string
    episodeTitle: string
    time: number
    duration: number
  }) {
    const previous = progress.value[titleId]
    const episodeTimes: Record<string, EpisodeProgress> = { ...(previous?.episodeTimes ?? {}) }
    episodeTimes[data.episodeId] = { time: data.time, duration: data.duration }
    progress.value = {
      ...progress.value,
      [titleId]: {
        episodeId: data.episodeId,
        episodeTitle: data.episodeTitle,
        time: data.time,
        duration: data.duration,
        updatedAt: Date.now(),
        episodeTimes,
      },
    }
    persist()
  }

  function remove(titleId: string) {
    const next = { ...progress.value }
    delete next[titleId]
    progress.value = next
    persist()
  }

  return { progress, get, getEpisodeTime, save, remove }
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
