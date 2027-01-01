import request from '@/utils/request'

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

export function getMediaLibrary() {
  return request.get<MediaLibraryVo>('/media/library')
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
