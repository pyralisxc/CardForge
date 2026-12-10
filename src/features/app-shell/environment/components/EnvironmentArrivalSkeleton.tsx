import styles from './EnvironmentArrival.module.css';

/** Shell-shaped placeholder shared by the route fallback and the Desk arrival cover. */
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
