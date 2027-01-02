import { ref } from 'vue'
import {
  deleteMediaRating, getMediaRatings, saveMediaRating,
  type MediaRatingDetailVo, type MediaRatingSummaryVo,
} from '@/api/media'

/** 模块级响应式状态，列表页与播放页共享；数据源为后端 MySQL + Redis 缓存 */
const ratings = ref<Record<string, MediaRatingSummaryVo>>({})
let loaded = false

function toSummary(detail: MediaRatingDetailVo): MediaRatingSummaryVo {
  return {
    titleId: detail.titleId,
    average: detail.average,
    count: detail.count,
    myScore: detail.myScore,
    myComment: detail.myComment,
    distribution: detail.distribution,
  }
}

export function useMediaRatings() {
  /** 装载全部评分概览，接口异常时按「无评分」降级，不影响影视库主链路 */
  async function fetch(force = false) {
    if (loaded && !force) return
    try {
      ratings.value = await getMediaRatings()
    } catch {
      ratings.value = {}
    } finally {
      loaded = true
    }
  }

  function get(titleId: string): MediaRatingSummaryVo | undefined {
    return ratings.value[titleId]
  }

  /** 用保存/取消后返回的最新详情同步共享状态 */
  function applyDetail(detail: MediaRatingDetailVo) {
    const next = { ...ratings.value }
    if (detail.count === 0) {
      delete next[detail.titleId]
    } else {
      next[detail.titleId] = toSummary(detail)
    }
    ratings.value = next
    loaded = true
  }

  async function save(titleId: string, score: number, comment: string) {
    const detail = await saveMediaRating(titleId, { score, comment: comment.trim() || undefined })
    applyDetail(detail)
    return detail
  }

  async function remove(titleId: string) {
    await deleteMediaRating(titleId)
    const next = { ...ratings.value }
    delete next[titleId]
    ratings.value = next
    loaded = true
  }

  return { ratings, fetch, get, save, remove, applyDetail }
}

/** 十分制分数 -> 星级（含半星），用于 el-rate 的 0~5 值 */
export function scoreToStars(score: number): number {
  return score / 2
}

/** 星级 -> 十分制整数分 */
export function starsToScore(stars: number): number {
  return Math.round(stars * 2)
}

/** 评分文案（对应 1~5 星） */
export const RATING_TEXTS = ['很差', '较差', '还行', '推荐', '力荐']
