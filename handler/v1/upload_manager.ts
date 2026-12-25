import fs from 'fs';
import path from 'path';
import type { UserUUID, v1_shared_upload } from '../../protocol/iface/v1/shared.iface.ts';
import {
    build_saved_filename,
    build_upload_record,
    extract_uuid_from_saved_name,
} from './upload_media.ts';

const uploads_root = path.resolve('./uploads');
const uuid_regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ResolvedUploadPath {
    namespace: string;
    saved_name: string;
    disk_path: string;
}

export interface CommitUploadInput {
    namespace: string;
    upload_uuid: string;
    original_file_name: string;
    canonical_ext: string;
    mime_type: string;
    temp_path: string;
    thumb_temp_path: string;
    has_thumbnail: boolean;
    duration?: number;
}

class UploadManager {
    private readonly cache = new Map<string, v1_shared_upload>();

    public get_root_dir(): string {
        return uploads_root;
    }

    public resolve_namespace_file(namespace: string, raw_path: string): string | null {
        if (!namespace || namespace === '.' || namespace === '..' || namespace.includes('/') || namespace.includes('\\')) {
            return null;
        }
        const prefix = `/uploads/${namespace}/`;
        if (!raw_path.startsWith(prefix)) {
            return null;
        }
        const file_name = raw_path.slice(prefix.length);
        if (!file_name || file_name.includes('/') || file_name.includes('\\') || file_name === '.' || file_name === '..') {
            return null;
        }
        const ns_dir = path.resolve(uploads_root, namespace);
        const candidate = path.resolve(ns_dir, file_name);
        if (!candidate.startsWith(ns_dir + path.sep)) {
            return null;
        }
        return candidate;
    }

    public resolve_user_file(user_id: UserUUID, raw_path: string): string | null {
        return this.resolve_namespace_file(user_id, raw_path);
    }

    public resolve_any_file(raw_path: string): ResolvedUploadPath | null {
        const match = /^\/uploads\/([^/\\]+)\/([^/\\]+)$/.exec(raw_path);
        if (!match) {
            return null;
        }
        const [, namespace, saved_name] = match;
        const disk_path = this.resolve_namespace_file(namespace, raw_path);
        if (!disk_path) {
            return null;
        }
        return { namespace, saved_name, disk_path };
    }

    public register(record: v1_shared_upload): void {
        this.cache.set(record.path, record);
    }

    public invalidate(raw_path: string): void {
        this.cache.delete(raw_path);
    }

    public invalidate_namespace(namespace: string): void {
        const prefix = `/uploads/${namespace}/`;
        for (const key of this.cache.keys()) {
            if (key.startsWith(prefix)) {
                this.cache.delete(key);
            }
        }
    }

    public async commit_upload(opts: CommitUploadInput): Promise<v1_shared_upload> {
        const saved_name = build_saved_filename(
            opts.upload_uuid,
            opts.original_file_name,
            opts.canonical_ext,
            opts.duration,
        );

        const ns_dir = path.resolve(uploads_root, opts.namespace);
        const thumbs_dir = path.join(ns_dir, 'thumbs');
        await fs.promises.mkdir(thumbs_dir, { recursive: true });

        const final_disk_path = path.join(ns_dir, saved_name);
        const final_thumb_path = path.join(thumbs_dir, `${opts.upload_uuid}.webp`);

        await fs.promises.copyFile(opts.temp_path, final_disk_path);
        await fs.promises.unlink(opts.temp_path).catch(() => { });

        let has_thumbnail = false;
        if (opts.has_thumbnail && fs.existsSync(opts.thumb_temp_path)) {
            await fs.promises.copyFile(opts.thumb_temp_path, final_thumb_path);
            has_thumbnail = true;
        }
        await fs.promises.unlink(opts.thumb_temp_path).catch(() => { });

        const stat = await fs.promises.stat(final_disk_path);
        const owner_id = uuid_regex.test(opts.namespace) ? opts.namespace : '';
        const record = build_upload_record({
            user_id: owner_id,
            saved_name,
            size: stat.size,
            uploaded_at: Math.floor(stat.mtimeMs),
            has_thumbnail,
            mime_type: opts.mime_type,
            duration: opts.duration,
        });
        record.path = `/uploads/${opts.namespace}/${saved_name}`;
        if (has_thumbnail) {
            record.thumbnail = `/uploads/${opts.namespace}/thumbs/${opts.upload_uuid}.webp`;
        }

        this.register(record);
        return record;
    }

    public async hydrate(raw_path: string): Promise<v1_shared_upload | null> {
        const cached = this.cache.get(raw_path);
        if (cached) {
            return cached;
        }

        const resolved = this.resolve_any_file(raw_path);
        if (resolved) {
            try {
                const stat = await fs.promises.stat(resolved.disk_path);
                const uuid = extract_uuid_from_saved_name(resolved.saved_name);
                const thumb_path = uuid
                    ? path.resolve(uploads_root, resolved.namespace, 'thumbs', `${uuid}.webp`)
                    : null;
                const has_thumbnail = thumb_path !== null && fs.existsSync(thumb_path);

                const owner_id = uuid_regex.test(resolved.namespace) ? resolved.namespace : '';
                const record = build_upload_record({
                    user_id: owner_id,
                    saved_name: resolved.saved_name,
                    size: stat.size,
                    uploaded_at: Math.floor(stat.mtimeMs),
                    has_thumbnail,
                });
                record.path = `/uploads/${resolved.namespace}/${resolved.saved_name}`;
                if (has_thumbnail && uuid) {
                    record.thumbnail = `/uploads/${resolved.namespace}/thumbs/${uuid}.webp`;
                }

                this.cache.set(raw_path, record);
                return record;
            } catch {
                // Missing on disk; fall through to safe fallback
            }
        }

        return null;

    }

    public async list_uploads(namespace: string): Promise<v1_shared_upload[]> {
        const ns_dir = path.resolve(uploads_root, namespace);
        if (!fs.existsSync(ns_dir)) {
            return [];
        }

        const thumbs_dir = path.join(ns_dir, 'thumbs');
        const available_thumbs = new Set<string>();
        if (fs.existsSync(thumbs_dir)) {
            try {
                const thumb_entries = await fs.promises.readdir(thumbs_dir);
                for (const thumb_file of thumb_entries) {
                    available_thumbs.add(thumb_file);
                }
            } catch {
                // Ignore unreadable thumbs dir
            }
        }

        const owner_id = uuid_regex.test(namespace) ? namespace : '';
        const entries = await fs.promises.readdir(ns_dir, { withFileTypes: true });
        const uploads: v1_shared_upload[] = [];

        for (const entry of entries) {
            if (!entry.isFile()) {
                continue;
            }
            const full_path = path.join(ns_dir, entry.name);
            try {
                const stat = await fs.promises.stat(full_path);
                const uuid = extract_uuid_from_saved_name(entry.name);
                const has_thumbnail = uuid !== null && available_thumbs.has(`${uuid}.webp`);
                const record = build_upload_record({
                    user_id: owner_id,
                    saved_name: entry.name,
                    size: stat.size,
                    uploaded_at: Math.floor(stat.mtimeMs),
                    has_thumbnail,
                });
                record.path = `/uploads/${namespace}/${entry.name}`;
                if (has_thumbnail && uuid) {
                    record.thumbnail = `/uploads/${namespace}/thumbs/${uuid}.webp`;
                }
                this.cache.set(record.path, record);
                uploads.push(record);
            } catch {
                continue;
            }
        }

        return uploads;
    }

    public async list_user_uploads(user_id: UserUUID): Promise<v1_shared_upload[]> {
        return this.list_uploads(user_id);
    }

    public async delete_upload(namespace: string, raw_path: string): Promise<boolean> {
        const disk_path = this.resolve_namespace_file(namespace, raw_path);
        if (!disk_path) {
            return false;
        }
        try {
            await fs.promises.unlink(disk_path);
        } catch {
            return false;
        }

        const saved_name = path.basename(disk_path);
        const uuid = extract_uuid_from_saved_name(saved_name);
        if (uuid) {
            const thumb_path = path.resolve(uploads_root, namespace, 'thumbs', `${uuid}.webp`);
            await fs.promises.unlink(thumb_path).catch(() => { });
        }

        this.invalidate(raw_path);
        return true;
    }

    public async delete_all_uploads(namespace: string): Promise<void> {
        const ns_dir = path.resolve(uploads_root, namespace);
        await fs.promises.rm(ns_dir, { recursive: true, force: true });
        this.invalidate_namespace(namespace);
    }
}

export const upload_manager = new UploadManager();
