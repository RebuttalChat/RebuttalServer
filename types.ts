import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import https from 'https';
import http from 'http';
import { type v0_shared_device, type ConnUUID } from './protocol/iface/v0/shared.iface.ts';
import type {
    PermissionsStorage,
    AccountStorage,
} from './storage/types.ts';
import { type StorageInterface } from './storage/interface.ts';
import type {
    v1_shared_room,
    v1_shared_user,
    UserUUID,
    RoomUUID,
    v1_shared_custom_window,
    v1_shared_device_metadata,
    PeerUUID,
} from './protocol/iface/v1/shared.iface.ts';
import { type any_stc_packet } from './protocol/iface/all.iface.ts';

export interface config {
    storage: string;
    plugins: string[];
    certpath?: string;
    keypath?: string;
    port?: number;
    servername?: string;
    servermotd?: string;
    serverimg?: string;
    gravatarfallback?: string;
    infinitesignup?: string;
    externaldomain?: string | null;
    externalport?: number | null;
    test_mode?: boolean;
    allow_config_updates?: boolean;
}

export interface contextMenu {
    label: string;
    permission_required: string;
    option: string;
}

export interface contextMenus {
    user: contextMenu[];
    text_room: contextMenu[];
    voice_room: contextMenu[];
    private_text_room: contextMenu[];
    private_voice_room: contextMenu[];
    message: contextMenu[];
}
export interface pendingTwoFactorLogin {
    user_id: UserUUID;
    protocol: string;
    conn_id: ConnUUID;
    device: v0_shared_device;
}

export type rebuttalSocket = WebSocket & {
    protocol_version: string;
    id: UserUUID | null;
    conn_id: ConnUUID | null;
    peer_id: PeerUUID | null;
    device: v0_shared_device | null;
    current_room: RoomUUID | null;
    name: string;
    suppress: boolean;
    pending_2fa_login: pendingTwoFactorLogin | null;
    pending_2fa_secret: string | null;
    peer_device_state: {
        webcam: boolean;
        audio: boolean;
        livestream: string | null;
        talking: boolean;
    }
};

export interface rebuttal {
    config: config;
    verbose: boolean,
    config_path: string;
    pending_restart_config: {
        plugins: string[];
        storage: string;
        restart_required: boolean;
    };
    storage: StorageInterface;
    server: https.Server | http.Server;
    app: typeof express.application;
    protocols: string[];
    connections: rebuttalSocket[];
    port: number;
    contextmenu: contextMenus;

    listen(post: number, hostname: string, fn: () => void): void;
    close(fn: () => void): void;

    sendTo(ws: rebuttalSocket, msg: any_stc_packet): void;
    sendToID(id: UserUUID, msg: any_stc_packet): void;
    sendToAll(wsList: rebuttalSocket[], msg: any_stc_packet, me?: rebuttalSocket | null): void;
    sendToAllV1(msg: any_stc_packet, me?: rebuttalSocket | null): void;
    sendToRoom(id: RoomUUID, msg: any_stc_packet, me?: rebuttalSocket | null): void;
    sendServerConfig(target?: rebuttalSocket): Promise<void>;
    syncPeerDeviceState(socket: rebuttalSocket, target?: rebuttalSocket): void;

    getPeersInRoom(id: RoomUUID): PeerUUID[]
    getPeerSocket(peer_id: PeerUUID): rebuttalSocket | undefined;
    sendToPeer(peer_id: PeerUUID, msg: any_stc_packet): boolean;
    sendToRoomMembers(id: RoomUUID, msg: any_stc_packet, me?: rebuttalSocket | null): Promise<void>;
    sendUpdateUsers(): Promise<void>;
    sendUpdateRooms(target?: rebuttalSocket): Promise<void>;
    sendPrivateRoomOverview(target?: rebuttalSocket): Promise<void>;
    sendUpdateDevices(id: UserUUID): Promise<void>;
    sendUpdatesMessages(id: RoomUUID): Promise<void>;
    sendUpdateServer(): void;

    disconnectId(id: UserUUID): void;
    disconnectConn(conn_uuid: ConnUUID): void;

    isUserConnected(id: UserUUID): boolean;
    isUserSuppressed(id: UserUUID): boolean;
    setUserSuppressed(id: UserUUID, suppressed: boolean): void;
    setRoom(socket: rebuttalSocket, id: RoomUUID | null): Promise<void>;
    getGroups(): Promise<PermissionsStorage>;
    presentCustomWindow(socket: rebuttalSocket, window: v1_shared_custom_window): void;
    closeCustomWindow(ws: rebuttalSocket, windowid: string): void;
    getExternalUrl(path?: string): string | null;

    buildDeviceList(id: UserUUID, current_conn_uuid?: ConnUUID): Promise<v1_shared_device_metadata[]>;
    saveConfig(): void;
    acceptsConfigUpdates(): boolean;

}

export type rebuttalInternal = rebuttal & {
    wss: WebSocketServer;
    startConnection(ws: rebuttalSocket): void;
    populateNewConfig(): Promise<void>;
    init(): void;

    updateUsers(): Promise<v1_shared_user[]>;
    updateRooms(): Promise<v1_shared_room[]>;
    getUser(acc: AccountStorage): v1_shared_user;
};
