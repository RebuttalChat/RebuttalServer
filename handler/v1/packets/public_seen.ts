import { type v1_packet_handler } from '../types.ts';

export const handle_public_seen: v1_packet_handler<'public_seen'> = async (server, socket, packet) => {
    const account = await server.storage.getAccountByID(socket.id);
    if (!account) {
        return;
    }
    account.public_seen = packet.value;
    await server.storage.updateAccount(account);
    await server.sendUpdateUsers();
};
