import { type ConnUUID, type v0_shared_device } from "../protocol/iface/v0/shared.iface.ts";
import { type UserUUID, type RoomUUID } from "../protocol/iface/v1/shared.iface.ts";

export interface AccountStorage {
    id: UserUUID;
    name: string;
    password_hash: string;
    avatar?: string;
    email: string;
    group: string;
    hidden?: boolean;
    /* 2FA secret, undefined means not enabled yet */
    two_factor_secret?: string;
}

export interface DeviceTrustStorage {
    /* The client-secret identifier */
    conn_uuid: ConnUUID;
    user_id: UserUUID;
    /* device descriptor */
    device: v0_shared_device;
    trusted_at: number;
    last_seen: number;
    last_full_2fa_at: number;
}

export interface RoomStorage {
    id: RoomUUID;
    name: string;
    type: string;
    position: number;
}

export interface PermissionsStorage {
    [key: string]: string[];
}

export interface pluginData {
    [key: string]: string;
}

// Stupid, I know, but keeps the data together
export type string_list = string[];

export type bool = boolean;

export type idx = number;

export type str = string;