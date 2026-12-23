import { list_user_uploads } from '../helpers.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_list_uploads: v1_packet_handler<'list_uploads'> = async (server, socket, packet) => {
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
    const uploads = await list_user_uploads(target_user_id);
    server.sendTo(socket, {
        type: 'update_uploads',
        user_id: target_user_id,
        uploads,
    });
};
