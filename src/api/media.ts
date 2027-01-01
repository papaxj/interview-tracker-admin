import request from '@/utils/request'

/** 使用者标识，后端按此值隔离进度数据（缺省 default） */
export const MEDIA_USER = 'default'
const userHeaders = { 'X-Media-User': MEDIA_USER }

/** 本地影视 - 单个视频文件 */
export interface MediaEpisodeVo {
  id: string
  title: string
  index: number
  fileName: string
  extension: string
  size: number
  relativePath: string
  directUrl: string
  hlsUrl: string
}

/** 本地影视 - 影片条目 */
export interface MediaTitleVo {
  id: string
  name: string
  type: 'movie' | 'series'
  relativePath: string
  episodeCount: number
  totalSize: number
  episodes: MediaEpisodeVo[]
  /** 用户选定的封面截帧时间点（秒），为空表示自动选择 */
  coverAt: number | null
}

export interface MediaLibraryVo {
  root: string
  titleCount: number
  videoCount: number
  totalSize: number
  ffmpegAvailable: boolean
  titles: MediaTitleVo[]
}

export interface MediaInfoVo {
  id: string
  durationSeconds: number
  container: string
  videoCodec: string
  audioCodec: string
  width: number
  height: number
  size: number
  nativePlayable: boolean
}

export type MediaQuality = 'auto' | 'original' | '1080p' | '720p'

/** 后端返回的观看进度（key 为条目ID） */
export interface MediaProgressVo {
  titleId: string
  episodeId: string
  episodeTitle: string
  time: number
  duration: number
  updatedAt: number
  episodeTimes: Record<string, { time: number; duration: number }>
}

export function getMediaLibrary() {
  return request.get<MediaLibraryVo>('/media/library')
}

/** 重新扫描电影目录，结果写入 MySQL 并刷新 Redis 缓存 */
export function refreshMediaLibrary() {
  return request.post<MediaLibraryVo>('/media/refresh')
}

export function getMediaProgress() {
  return request.get<Record<string, MediaProgressVo>>('/media/progress', { headers: userHeaders })
}

export function saveMediaProgress(titleId: string, data: {
  episodeId: string
  episodeTitle: string
  time: number
  duration: number
}) {
  return request.put<MediaProgressVo>(`/media/progress/${titleId}`, data, { headers: userHeaders })
}

export function deleteMediaProgress(titleId: string) {
  return request.delete<void>(`/media/progress/${titleId}`, { headers: userHeaders })
}

/** 保存封面截帧时间点，不传 at 表示恢复自动选择 */
export function setCoverAt(titleId: string, at?: number) {
  return request.put<number | null>(`/media/thumb-at/${titleId}`, undefined, {
    params: at == null ? {} : { t: at },
    headers: userHeaders,
  })
}

export function getMediaInfo(id: string) {
  return request.get<MediaInfoVo>(`/media/info/${id}`)
}

export function getHlsUrl(id: string, quality: MediaQuality = 'auto') {
  return `/api/media/playlist/${id}?q=${quality}`
}

export function getDirectUrl(id: string) {
  return `/api/media/direct/${id}`
}

/** 影片封面（从视频实际画面截取的一帧），atSecond 可选，用于换一帧 */
export function getThumbnailUrl(id: string, atSecond?: number) {
  const base = `/api/media/thumbnail/${id}`
  return atSecond == null ? base : `${base}?t=${Math.floor(atSecond)}`
}
