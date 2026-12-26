import event from '../../events.ts';
import { type rebuttal } from '../../types.ts';
import { type UserUUID, type v1_shared_upload } from '../../protocol/iface/v1/shared.iface.ts';
import { upload_manager } from './upload_manager.ts';

export function resolve_user_upload_file(user_id: UserUUID, raw_path: string): string | null {
    return upload_manager.resolve_user_file(user_id, raw_path);
}

export function resolve_any_upload_file(raw_path: string): string | null {
    return upload_manager.resolve_any_file(raw_path)?.disk_path ?? null;
}

export async function list_user_uploads(user_id: UserUUID): Promise<v1_shared_upload[]> {
    return upload_manager.list_user_uploads(user_id);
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
        await upload_manager.delete_all_uploads(target_user_id);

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
