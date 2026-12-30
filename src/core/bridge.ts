import {
  Ech,
  Http,
  type EchStatus,
  type HttpFetchRequest,
  type HttpFetchResponse,
} from "zaobi-native";

export {
  Ech,
  Http,
  type EchStatus,
  type HttpFetchRequest,
  type HttpFetchResponse,
};

export interface EchStartupDriver {
  init(): Promise<void>;
  connectBootstrap(bootstrapDoh?: string): Promise<string>;
  fetchConfig(bootstrapDoh: string): Promise<void>;
  verifyAndFinish(): Promise<EchStatus>;
  useDirect(): Promise<void>;
}

export const nativeEchDriver: EchStartupDriver = {
  init: () => Ech.init(),
  connectBootstrap: (bootstrapDoh?: string) => Ech.connectBootstrap(bootstrapDoh),
  fetchConfig: (bootstrapDoh: string) => Ech.fetchConfig(bootstrapDoh),
  verifyAndFinish: () => Ech.verifyAndFinish(),
  useDirect: () => Ech.useDirect(),
};
