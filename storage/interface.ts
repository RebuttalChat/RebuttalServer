import { type ConnUUID } from "../protocol/iface/v0/shared.iface.ts";
import {
    type RoomUUID,
    type UserUUID,
    type v1_shared_message_ephemeral,
    type v1_shared_message_real,
    type v1_shared_message_reference,
} from "../protocol/iface/v1/shared.iface.ts";
import {
    type RoomStorage,
    type AccountStorage,
    type pluginData,
    type DeviceTrustStorage,
    type SeenMarkerStorage,
    type StoredMessage,
} from "./types.ts";

export interface BackendStorageInterface {
    createAccount(user: AccountStorage, password: string): Promise<void>;
    createRoom(details: RoomStorage): Promise<void>;
    addNewMessage(message: StoredMessage): Promise<void>;
    addGroupPermission(groupname: string, permission: string): Promise<void>;
    createGroup(groupname: string): Promise<void>;
    generateSignUp(group: string, invite: string): Promise<void>;

    getRoomByID(roomid: RoomUUID): Promise<RoomStorage | null>;
    getAccountByLogin(
        email: string,
        password: string,
    ): Promise<AccountStorage | null>;
    getAccountByID(userid: UserUUID): Promise<AccountStorage | null>;
    getAllRooms(): Promise<RoomStorage[]>;
    getAllAccounts(): Promise<AccountStorage[]>;
    getTextForRoom(uuid: RoomUUID, segment: number): Promise<StoredMessage[]>;
    getTextRoomNewestSegment(uuid: RoomUUID): Promise<number>;
    getMessage(
        roomid: RoomUUID,
        messageid: number,
    ): Promise<StoredMessage | null>;
    getAccountPermission(userid: UserUUID, permission: string): Promise<boolean>;
    getGroupPermission(groupname: string, permission: string): Promise<boolean>;
    getGroupPermissionList(groupname: string): Promise<string[]>;
    getGroups(): Promise<string[]>;
    getPluginData(plugin_name: string, key: string): Promise<string | null>;
    getAllPluginData(plugin_name: string): Promise<pluginData | null>;
    getLastMessageIdx(roomid: RoomUUID): Promise<number | null>;

    updateAccount(details: AccountStorage): Promise<void>;
    updateRoom(details: RoomStorage): Promise<void>;
    updateMessage(
        contents: StoredMessage,
    ): Promise<void>;
    setAccountGroup(userid: UserUUID, groupname: string): Promise<void>;
    setAccountPassword(userid: UserUUID, password: string): Promise<void>;
    setPluginData(
        plugin_name: string,
        key: string,
        value: string,
    ): Promise<void>;

    removeAccount(userid: UserUUID): Promise<void>;
    removeRoom(roomid: RoomUUID): Promise<void>;
    removeMessage(roomid: RoomUUID, messageid: number): Promise<void>;
    removeGroupPermission(groupname: string, permission: string): Promise<void>;
    removeGroup(groupname: string): Promise<void>;
    expendSignUp(invite: string): Promise<string | null>;

    getSeenMarkersForUser(user_id: UserUUID): Promise<SeenMarkerStorage[]>;
    getAllSeenMarkers(): Promise<SeenMarkerStorage[]>;
    setSeenMarker(user_id: UserUUID, room_id: RoomUUID, idx: number): Promise<void>;
    removeSeenMarkersForUser(user_id: UserUUID): Promise<void>;
    removeSeenMarkersForRoom(room_id: RoomUUID): Promise<void>;

    getDeviceTrust(conn_uuid: ConnUUID): Promise<DeviceTrustStorage | null>;
    getDevicesForUser(user_id: UserUUID): Promise<DeviceTrustStorage[]>;
    updateDeviceTrust(record: DeviceTrustStorage): Promise<void>;
    removeDeviceTrust(conn_uuid: ConnUUID): Promise<void>;

    deletePluginData(plugin_name: string, key: string): Promise<void>;
    deleteAllPluginData(plugin_name: string): Promise<void>;
    exit(): Promise<void>;
}

export interface StorageInterface {
    createAccount(user: AccountStorage, password: string): Promise<void>;
    createRoom(details: RoomStorage): Promise<void>;
    addNewMessage(
        room_id: RoomUUID,
        user_id: UserUUID,
        message: v1_shared_message_ephemeral,
    ): Promise<v1_shared_message_real>;
    addNewPluginMessage(
        type: string,
        room_id: RoomUUID,
        user_name: string,
        image: string,
        text: string,
        url: string[],
        attachment: string[],
        reply: v1_shared_message_reference[],
        tags: UserUUID[],
    ): Promise<v1_shared_message_real>;
    addGroupPermission(groupname: string, permission: string): Promise<void>;
    createGroup(groupname: string): Promise<void>;
    generateSignUp(group: string, invite: string): Promise<void>;

    getRoomByID(roomid: RoomUUID): Promise<RoomStorage | null>;
    getAccountByLogin(
        email: string,
        password: string,
    ): Promise<AccountStorage | null>;
    getAccountByID(userid: UserUUID): Promise<AccountStorage | null>;
    getAllRooms(): Promise<RoomStorage[]>;
    getAllAccounts(): Promise<AccountStorage[]>;
    getTextForRoom(uuid: RoomUUID, segment: number): Promise<v1_shared_message_real[]>;
    getTextRoomNewestSegment(uuid: RoomUUID): Promise<number>;
    getMessage(
        roomid: RoomUUID,
        messageid: number,
    ): Promise<v1_shared_message_real | null>;
    getAccountPermission(userid: UserUUID, permission: string): Promise<boolean>;
    getGroupPermission(groupname: string, permission: string): Promise<boolean>;
    getGroupPermissionList(groupname: string): Promise<string[]>;
    getGroups(): Promise<string[]>;
    getPluginData(plugin_name: string, key: string): Promise<string | null>;
    getAllPluginData(plugin_name: string): Promise<pluginData | null>;
    getLastMessageIdx(roomid: RoomUUID): Promise<number | null>;

    updateAccount(details: AccountStorage): Promise<void>;
    updateRoom(details: RoomStorage): Promise<void>;
    updateMessage(
        contents: v1_shared_message_real,
    ): Promise<void>;
    setAccountGroup(userid: UserUUID, groupname: string): Promise<void>;
    setAccountPassword(userid: UserUUID, password: string): Promise<void>;
    setPluginData(
        plugin_name: string,
        key: string,
        value: string,
    ): Promise<void>;

    removeAccount(userid: UserUUID): Promise<void>;
    removeRoom(roomid: RoomUUID): Promise<void>;
    removeMessage(roomid: RoomUUID, messageid: number): Promise<void>;
    removeGroupPermission(groupname: string, permission: string): Promise<void>;
    removeGroup(groupname: string): Promise<void>;
    expendSignUp(invite: string): Promise<string | null>;

    getSeenMarkersForUser(user_id: UserUUID): Promise<SeenMarkerStorage[]>;
    getAllSeenMarkers(): Promise<SeenMarkerStorage[]>;
    setSeenMarker(user_id: UserUUID, room_id: RoomUUID, idx: number): Promise<void>;
    removeSeenMarkersForUser(user_id: UserUUID): Promise<void>;
    removeSeenMarkersForRoom(room_id: RoomUUID): Promise<void>;

    getDeviceTrust(conn_uuid: ConnUUID): Promise<DeviceTrustStorage | null>;
    getDevicesForUser(user_id: UserUUID): Promise<DeviceTrustStorage[]>;
    updateDeviceTrust(record: DeviceTrustStorage): Promise<void>;
    removeDeviceTrust(conn_uuid: ConnUUID): Promise<void>;

    deletePluginData(plugin_name: string, key: string): Promise<void>;
    deleteAllPluginData(plugin_name: string): Promise<void>;
    exit(): Promise<void>;
}
