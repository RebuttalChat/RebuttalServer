import fs from 'fs';
import { list_user_uploads, resolve_user_upload_file } from '../helpers.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_delete_upload: v1_packet_handler<'delete_upload'> = async (server, socket, packet) => {
    const target_user_id = packet.user_id ?? socket.id;
    if (target_user_id !== socket.id) {
        const can_manage_uploads = await server.storage.getAccountPermission(
            socket.id,
            'manageUserUploads',
        );
        if (!can_manage_uploads) {
            server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
            return;
        }
    }
    const disk_path = resolve_user_upload_file(target_user_id, packet.path);
    if (!disk_path || !fs.existsSync(disk_path)) {
        server.sendTo(socket, { type: 'warning', reason: 'Upload not found' });
        return;
    }
    await fs.promises.unlink(disk_path);
    const uploads = await list_user_uploads(target_user_id);
    server.sendTo(socket, {
        type: 'update_uploads',
        user_id: target_user_id,
        uploads,
    });
};
