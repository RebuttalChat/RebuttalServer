import { type v1_packet_handler } from '../types.ts';

export const handle_set_gravatar_fallback: v1_packet_handler<'set_gravatar_fallback'> = async (server, socket, packet) => {
    if (!(await server.storage.getAccountPermission(socket.id, 'serverConfig'))) {
        server.sendTo(socket, { type: 'warning', reason: 'Permission denied' });
        return;
    }
    server.config.gravatarfallback = packet.gravatar_fallback ?? undefined;
    server.saveConfig();
    await server.sendServerConfig();
};
