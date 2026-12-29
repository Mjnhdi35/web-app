import { Card, CardDescription, CardHeader, CardTitle } from '@web-app/ui/components/card';
import { Container } from '@web-app/ui/components/container';
import styles from './page.module.css';

export default function Home() {
  return (
    <Container render={<main />} className={styles['page'] ?? ''}>
      <Card>
        <CardHeader>
          <CardTitle>Admin</CardTitle>
          <CardDescription>
            There is no sign-in yet, so nothing can be managed here.
          </CardDescription>
        </CardHeader>
      </Card>
    </Container>
  );
}
