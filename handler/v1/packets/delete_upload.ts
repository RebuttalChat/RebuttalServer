import { upload_manager } from '../upload_manager.ts';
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
    const deleted = await upload_manager.delete_upload(target_user_id, packet.path);
    if (!deleted) {
        server.sendTo(socket, { type: 'warning', reason: 'Upload not found' });
        return;
    }
    const uploads = await upload_manager.list_user_uploads(target_user_id);
    const update_packet = {
        type: 'update_uploads' as const,
        user_id: target_user_id,
        uploads,
    };
    server.sendToID(target_user_id, update_packet);
    if (target_user_id !== socket.id) {
        server.sendTo(socket, update_packet);
    }

};
