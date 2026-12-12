import styles from './EnvironmentArrival.module.css';

/** What every layer of opening the workspace says, so the route fallback,
 * the account restore and the Desk arrival read as one loading screen. */
export const WORKSPACE_ARRIVAL_COPY = {
  label: 'Opening your Desk',
  detail: 'Gathering your work and workspace settings.',
} as const;

/** Shell-shaped placeholder shared by the route fallback, the account restore and the Desk arrival cover. */
export function EnvironmentArrivalSkeleton({ label, detail }: { label: string; detail?: string }) {
  return (
    <div className={styles.skeleton} data-environment-arrival-skeleton>
      <div className={styles.rail} aria-hidden="true">
        <span className={styles.brand} />
        <span className={styles.railItem} />
        <span className={styles.railItem} />
        <span className={styles.railItem} />
      </div>
      <div className={styles.band} aria-hidden="true" />
      <div className={styles.canvas}>
        <div className={styles.message}>
          <strong>{label}</strong>
          {detail ? <p>{detail}</p> : null}
        </div>
      </div>
    </div>
  );
}
