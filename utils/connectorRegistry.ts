import {
  type AccountCapability,
  type AccountConnectionStatus,
  type AccountProviderId,
  type ConnectedAccountRecord,
} from './accountsStore';

export interface ConnectorAuthResult {
  account: ConnectedAccountRecord | null;
  accessToken?: string | null;
  warning?: string;
}

export interface ServiceConnector {
  readonly id: AccountProviderId;
  readonly label: string;
  readonly shortLabel: string;
  readonly capabilities: readonly AccountCapability[];
  connect(hint?: string, options?: { forceConsent?: boolean }): Promise<ConnectorAuthResult>;
  disconnect(accountId: string): Promise<void> | void;
  getAccountStatus(accountId: string, now?: number): AccountConnectionStatus;
  getAccessToken?(accountId?: string): string | null;
}

const connectorMap = new Map<AccountProviderId, ServiceConnector>();

export function registerConnector(connector: ServiceConnector): void {
  if (!connector?.id) {
    throw new Error('ServiceConnector requires a non-empty id');
  }
  connectorMap.set(connector.id, connector);
}

export function unregisterConnector(providerId: AccountProviderId): boolean {
  return connectorMap.delete(providerId);
}

export function getConnector(providerId: AccountProviderId): ServiceConnector | undefined {
  return connectorMap.get(providerId);
}

export function listConnectors(capability?: AccountCapability): ServiceConnector[] {
  const all = Array.from(connectorMap.values());
  if (!capability) return all;
  return all.filter((c) => c.capabilities.includes(capability));
}

export function resolveAccountStatus(
  account: Pick<ConnectedAccountRecord, 'id' | 'provider' | 'status'>,
  now = Date.now(),
): AccountConnectionStatus {
  const connector = connectorMap.get(account.provider);
  if (!connector) return account.status || 'disconnected';
  return connector.getAccountStatus(account.id, now);
}
