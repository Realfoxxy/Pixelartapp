import { serveRpc } from '../workers/rpc';
import { storageOps } from './storageOps';

serveRpc(storageOps);
