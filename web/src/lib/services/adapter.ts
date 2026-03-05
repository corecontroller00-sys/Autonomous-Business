export interface ServiceAdapter {
  name: string;
  isConfigured(): boolean;
  healthCheck(): Promise<boolean>;
}

export class ServiceNotConfiguredError extends Error {
  constructor(serviceName: string) {
    super(
      `Service "${serviceName}" is not configured. Required environment variables are missing.`,
    );
    this.name = 'ServiceNotConfiguredError';
  }
}

export function requireConfigured(adapter: ServiceAdapter): void {
  if (!adapter.isConfigured()) {
    throw new ServiceNotConfiguredError(adapter.name);
  }
}
