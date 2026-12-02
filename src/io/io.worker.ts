import { serveRpc } from '../workers/rpc';
import { ioOps } from './ioOps';

serveRpc(ioOps);
