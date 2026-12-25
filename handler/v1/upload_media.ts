import path from 'path';
import type { v1_shared_upload, UserUUID } from '../../protocol/iface/v1/shared.iface.ts';

export const max_upload_bytes = 100 * 1024 * 1024; // 100 MB
export const min_free_disk_bytes = 500 * 1024 * 1024; // 500 MB safety buffer

export const allowed_mime_to_ext: Record<string, string> = {
    // Images
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/x-matroska': 'mkv',
    'application/ogg': 'ogg',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/opus': 'opus',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/flac': 'flac',
    'audio/webm': 'weba',
    'audio/vnd.wave': 'wav',
};

const ext_to_mime: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    ogg: 'audio/ogg',
    opus: 'audio/opus',
    wav: 'audio/wav',
    flac: 'audio/flac',
    weba: 'audio/webm',
};

export function mime_from_filename(file_name: string): string {
    const ext = path.extname(file_name).slice(1).toLowerCase();
    return ext_to_mime[ext] ?? 'application/octet-stream';
}

export function extract_uuid_from_saved_name(saved_name: string): string | null {
    const match = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_/i.exec(saved_name);
    return match ? match[1] : null;
}

export function extract_duration_from_saved_name(saved_name: string): number | undefined {
    const match = /^[0-9a-f-]{36}_d(\d+(?:\.\d+)?)_/i.exec(saved_name);
    if (!match) {
        return undefined;
    }
    const parsed = Number(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function build_saved_filename(
    uuid: string,
    original_name: string,
    canonical_ext: string,
    duration?: number,
): string {
    const base = path.basename(original_name, path.extname(original_name));
    const clean_base = base.replace(/[^a-z0-9-_]/gi, '') || 'file';
    const dur_tag =
        typeof duration === 'number' && Number.isFinite(duration) && duration > 0
            ? `_d${Number(duration.toFixed(2))}`
            : '';
    return `${uuid}${dur_tag}_${clean_base}.${canonical_ext}`;
}

export function build_upload_record(opts: {
    user_id: UserUUID;
    saved_name: string;
    size: number;
    uploaded_at: number;
    has_thumbnail: boolean;
    mime_type?: string;
    duration?: number;
}): v1_shared_upload {
    const uuid = extract_uuid_from_saved_name(opts.saved_name);
    const mime_type = opts.mime_type ?? mime_from_filename(opts.saved_name);
    const duration = opts.duration ?? extract_duration_from_saved_name(opts.saved_name);

    return {
        path: `/uploads/${opts.user_id}/${opts.saved_name}`,
        ...(opts.has_thumbnail && uuid
            ? { thumbnail: `/uploads/${opts.user_id}/thumbs/${uuid}.webp` }
            : {}),
        mime_type,
        file_name: opts.saved_name,
        user_id: opts.user_id,
        uploaded_at: opts.uploaded_at,
        size: opts.size,
        ...(duration !== undefined ? { duration } : {}),
    };
}
