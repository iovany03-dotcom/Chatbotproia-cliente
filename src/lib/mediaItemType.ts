export type MediaFileType = 'image' | 'document' | 'video'

export function mediaAttachmentType(fileType?: string | null): MediaFileType {
  return fileType === 'document' ? 'document' : fileType === 'video' ? 'video' : 'image'
}

export const MEDIA_VIDEO_MAX_BYTES = 16 * 1024 * 1024

export const MEDIA_VIDEO_SOURCE_MAX_BYTES = 100 * 1024 * 1024
export const MEDIA_VIDEO_SOURCE_PREFIX = 'video-src-'
