import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';

/** One status-bar slot and choreography for both synchronization backends. */
export default function SyncActivity({ busy, icon = 'refresh-cw' }: { busy: boolean; icon?: string }) {
  return <span className="sync-activity">{busy ? <LoadingIndicator label="正在同步" compact /> : <Icon name={icon} size={16} />}</span>;
}
