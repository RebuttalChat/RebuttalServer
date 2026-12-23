import fs from 'fs';
import path from 'path';
import event from '../../events.ts';
import { type rebuttal } from '../../types.ts';
import { type UserUUID, type v1_shared_upload } from '../../protocol/iface/v1/shared.iface.ts';

export function resolve_user_upload_file(user_id: UserUUID, raw_path: string): string | null {
    const user_dir = path.resolve('./uploads', user_id);
    const prefix = `/uploads/${user_id}/`;
    if (!raw_path.startsWith(prefix)) {
        return null;
    }
    const file_name = raw_path.slice(prefix.length);
    if (!file_name || file_name.includes('/') || file_name.includes('\\') || file_name === '.' || file_name === '..') {
        return null;
    }
    const candidate = path.resolve(user_dir, file_name);
    if (!candidate.startsWith(user_dir + path.sep)) {
        return null;
    }
    return candidate;
}

export function resolve_any_upload_file(raw_path: string): string | null {
    const match = /^\/uploads\/([^/\\]+)\/([^/\\]+)$/.exec(raw_path);
    if (!match) {
        return null;
    }
    const [, owner_id, file_name] = match;
    if (owner_id === '.' || owner_id === '..' || file_name === '.' || file_name === '..') {
        return null;
    }
    return resolve_user_upload_file(owner_id, raw_path);
}

export async function list_user_uploads(user_id: UserUUID): Promise<v1_shared_upload[]> {
    const user_dir = path.join('./uploads', user_id);
    if (!fs.existsSync(user_dir)) {
        return [];
    }
    const entries = await fs.promises.readdir(user_dir, { withFileTypes: true });
    const uploads: v1_shared_upload[] = [];
    for (const entry of entries) {
        if (!entry.isFile()) {
            continue;
        }
        const full_path = path.join(user_dir, entry.name);
        try {
            const stat = await fs.promises.stat(full_path);
            uploads.push({
                path: `/uploads/${user_id}/${entry.name}`,
                file_name: entry.name,
                user_id,
                uploaded_at: Math.floor(stat.mtimeMs),
                size: stat.size,
            });
        } catch {
            continue;
        }
    }

    return uploads;
}

export async function delete_user_account(
    server: rebuttal,
    target_user_id: UserUUID,
    with_vengeance: boolean,
): Promise<void> {
    const devices = await server.storage.getDevicesForUser(target_user_id);
    for (const dev of devices) {
        await server.storage.removeDeviceTrust(dev.conn_uuid);
    }

    if (with_vengeance) {
        const user_upload_dir = path.join('./uploads', target_user_id);
        await fs.promises.rm(user_upload_dir, { recursive: true, force: true });

        const rooms = await server.storage.getAllRooms();
        for (const room of rooms) {
            if (room.type !== 'text') {
                continue;
            }
            const newest_segment = await server.storage.getTextRoomNewestSegment(room.id);
            let removed_any = false;
            for (let seg = 0; seg <= newest_segment; seg++) {
                const messages = await server.storage.getTextForRoom(room.id, seg);
                for (const msg of messages) {
                    if (msg.user_id === target_user_id) {
                        await server.storage.removeMessage(room.id, msg.ref.idx);
                        removed_any = true;
                    }
                }
            }
            if (removed_any) {
                await server.sendUpdatesMessages(room.id);
            }
        }
    }

    server.disconnectId(target_user_id);
    await event.trigger('userdelete', {
        userUuid: target_user_id,
    });
    server.disconnectId(target_user_id);
    await server.storage.removeAccount(target_user_id);
    await server.sendUpdateUsers();
}

export function count_graphemes(input: string): number {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return [...segmenter.segment(input)].length;
}
