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

/** 本地影视 - 音轨/字幕轨（index 为 ffprobe 绝对流索引，ordinal 为同类相对序号） */
export interface MediaTrackVo {
  index: number
  codec: string
  language: string
  title: string
  channels: number
  /** 字幕渲染方式：external=WebVTT 外挂，burn=ffmpeg 烧录；音轨为 null */
  mode: 'external' | 'burn' | null
  label: string
  ordinal: number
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
  audioTracks: MediaTrackVo[]
  subtitleTracks: MediaTrackVo[]
}

/** 本地影视 - 评分概览（十分制，5 星每星 2 分） */
export interface MediaRatingSummaryVo {
  titleId: string
  average: number
  count: number
  myScore: number | null
  myComment: string | null
  /** 索引 0~4 对应 5 星~1 星的人数 */
  distribution: number[]
}

export interface MediaRatingEntryVo {
  userKey: string
  score: number
  comment: string | null
  updatedAt: number
}

export interface MediaRatingDetailVo extends MediaRatingSummaryVo {
  entries: MediaRatingEntryVo[]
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
  /** 音轨偏好（相对序号，null 表示默认） */
  audioIndex: number | null
  /** 字幕偏好（相对序号，null 表示关闭） */
  subtitleIndex: number | null
  /** 该影片/剧集上次选择的清晰度，null 表示自动（推荐） */
  quality: MediaQuality | null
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

/** 保存音轨/字幕/清晰度播放偏好，按影片条目维度落 MySQL + Redis */
export function saveMediaPreference(titleId: string, data: {
  audioIndex: number
  subtitleIndex: number
  quality: MediaQuality | null
}) {
  return request.put<MediaProgressVo>(`/media/preference/${titleId}`, data, { headers: userHeaders })
}

/** 批量取回有评分条目的平均分、人数、星级分布与我的评分 */
export function getMediaRatings() {
  return request.get<Record<string, MediaRatingSummaryVo>>('/media/ratings', { headers: userHeaders })
}

/** 单部影片评分详情，含全部短评 */
export function getMediaRatingDetail(titleId: string) {
  return request.get<MediaRatingDetailVo>(`/media/rating/${titleId}`, { headers: userHeaders })
}

/** 打分/改分，score 为 1-10 分 */
export function saveMediaRating(titleId: string, data: { score: number; comment?: string }) {
  return request.put<MediaRatingDetailVo>(`/media/rating/${titleId}`, data, { headers: userHeaders })
}

/** 取消我的评分 */
export function deleteMediaRating(titleId: string) {
  return request.delete<void>(`/media/rating/${titleId}`, { headers: userHeaders })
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

/** a/s 为 ffprobe 绝对流索引：-1 表示默认音轨、不烧录字幕 */
export function getHlsUrl(id: string, quality: MediaQuality = 'auto', audioIndex = -1, subtitleIndex = -1) {
  let url = `/api/media/playlist/${id}?q=${quality}`
  if (audioIndex >= 0) url += `&a=${audioIndex}`
  if (subtitleIndex >= 0) url += `&s=${subtitleIndex}`
  return url
}

/** 文本字幕轨抽出的整片 WebVTT */
export function getSubtitleUrl(id: string, index: number) {
  return `/api/media/subtitle/${id}/${index}`
}

export function getDirectUrl(id: string) {
  return `/api/media/direct/${id}`
}

/** 影片封面（从视频实际画面截取的一帧），atSecond 可选，用于换一帧 */
export function getThumbnailUrl(id: string, atSecond?: number) {
  const base = `/api/media/thumbnail/${id}`
  return atSecond == null ? base : `${base}?t=${Math.floor(atSecond)}`
}
