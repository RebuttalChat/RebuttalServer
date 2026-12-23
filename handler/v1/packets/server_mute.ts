import { type v1_packet_handler } from '../types.ts';

export const handle_server_mute: v1_packet_handler<'server_mute'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'suppressUser')) {
        if (packet.user_id && typeof packet.suppress === 'boolean') {
            server.setUserSuppressed(packet.user_id, packet.suppress);
            server.sendToAllV1({
                type: 'server_mute',
                user_id: packet.user_id,
                message: packet.suppress,
            });
        }
    } else {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied',
        });
    }
};

