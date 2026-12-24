import { createContext, useContext } from 'react';
import { createApi, type Api } from './client';
import { transport } from './transport';

/**
 * React context hands a value to every component below a provider without passing it
 * through props. Components get the API client from here, so a test can render any of
 * them inside <ApiContext value={mockClient}>. Without a provider they get the app's own
 * client, built on the shared transport (the mock one in mock mode).
 */
export const ApiContext = createContext<Api>(createApi(transport));

export const useApi = (): Api => useContext(ApiContext);
