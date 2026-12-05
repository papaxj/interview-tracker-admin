import request from '@/utils/request'
import type { PageParams, PageResult } from '@/types/api'

// ---------- 存放位置 ----------
export interface HomeLocationVo {
  id: number
  parentId?: number | null
  name: string
  type?: string
  sortOrder?: number
  itemCount?: number
  remark?: string
  createdAt?: string
  updatedAt?: string
}

export interface HomeLocationSaveRequest {
  parentId?: number | null
  name: string
  type?: string
  sortOrder?: number
  remark?: string
}

export function getLocationTree() {
  return request.get<HomeLocationVo[]>('/home/locations/tree')
}

export function createLocation(data: HomeLocationSaveRequest) {
  return request.post<HomeLocationVo>('/home/locations', data)
}

export function updateLocation(id: number, data: HomeLocationSaveRequest) {
  return request.put<HomeLocationVo>(`/home/locations/${id}`, data)
}

export function deleteLocation(id: number) {
  return request.delete<void>(`/home/locations/${id}`)
}

// ---------- 家庭物品 ----------
export interface HomeItemVo {
  id: number
  locationId: number
  locationName?: string
  name: string
  category?: string
  quantity?: number
  unit?: string
  brandModel?: string
  purchaseDate?: string
  price?: number
  warrantyDate?: string
  expireDate?: string
  status?: number
  tags?: string
  remark?: string
  photoUrls: string[]
  createdAt?: string
  updatedAt?: string
}

export interface HomeItemSaveRequest {
  locationId: number
  name: string
  category?: string
  quantity?: number
  unit?: string
  brandModel?: string
  purchaseDate?: string
  price?: number
  warrantyDate?: string
  expireDate?: string
  status?: number
  tags?: string
  remark?: string
  photoUrls: string[]
}

export interface HomeItemQuery extends PageParams {
  locationId?: number
  keyword?: string
  category?: string
  status?: number
  tag?: string
}

export function getItemList(params?: HomeItemQuery) {
  return request.get<PageResult<HomeItemVo>>('/home/items', { params })
}

export function getItemDetail(id: number) {
  return request.get<HomeItemVo>(`/home/items/${id}`)
}

export function createItem(data: HomeItemSaveRequest) {
  return request.post<HomeItemVo>('/home/items', data)
}

export function updateItem(id: number, data: HomeItemSaveRequest) {
  return request.put<HomeItemVo>(`/home/items/${id}`, data)
}

export function deleteItem(id: number) {
  return request.delete<void>(`/home/items/${id}`)
}

// ---------- 图片上传 ----------
export interface HomeImageVo {
  url: string
}

export function uploadHomeImage(file: File) {
  const formData = new FormData()
  formData.append('file', file)
  return request.post<HomeImageVo>('/home/images', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}
