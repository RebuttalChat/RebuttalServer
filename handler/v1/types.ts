import { type rebuttal, type rebuttalSocket } from '../../types.ts';
import { type v1_cts_packet } from '../../protocol/iface/v1/client_to_server.iface.ts';
import { type UserUUID, type PeerUUID } from '../../protocol/iface/v1/shared.iface.ts';
import { type ConnUUID } from '../../protocol/iface/v0/shared.iface.ts';

export type authenticated_socket = rebuttalSocket & {
    id: UserUUID;
    conn_id: ConnUUID;
    peer_id: PeerUUID;
};

export type v1_packet_for<K extends v1_cts_packet['type']> = Extract<v1_cts_packet, { type: K }>;

export type v1_packet_handler<K extends v1_cts_packet['type']> = (
    server: rebuttal,
    socket: authenticated_socket,
    packet: v1_packet_for<K>,
) => Promise<void>;

export type v1_handler_map = {
    [K in v1_cts_packet['type']]: v1_packet_handler<K>;
};
