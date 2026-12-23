import { type rebuttal, type rebuttalSocket } from '../../types.ts';
import { type v0_cts_packet } from '../../protocol/iface/v0/client_to_server.iface.ts';

export type V0Packet<T extends v0_cts_packet['type']> = Extract<v0_cts_packet, { type: T }>;

export type V0PacketHandler<T extends v0_cts_packet['type']> = (
    server: rebuttal,
    socket: rebuttalSocket,
    packet: V0Packet<T>,
) => Promise<void>;
