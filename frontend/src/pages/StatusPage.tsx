import { useHealth } from '../entities/health/useHealth';

export function StatusPage() {
  return (
    <main>
      <h1>Gridly</h1>
      <div role="status">
        <HealthStatus />
      </div>
    </main>
  );
}

function HealthStatus() {
  const health = useHealth();

  if (health.isPending) return <p>Перевіряємо стан…</p>;
  // Checked before data: after a failed refresh the query still holds the last good answer.
  if (health.isError) return <p>Сервер недоступний</p>;

  return (
    <>
      <p>Сервер працює</p>
      <p>{health.data.database === 'up' ? 'База даних працює' : 'База даних недоступна'}</p>
    </>
  );
}
