import { Card, CardContent, CardHeader, CardTitle } from '@web-app/ui/components/card';
import { Container } from '@web-app/ui/components/container';
import styles from './page.module.css';
import { SignInForm } from '../../../components/sign-in-form';

export default function SignIn() {
  return (
    <Container render={<main />} className={styles['page'] ?? ''}>
      <Card>
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
        </CardHeader>
        <CardContent>
          <SignInForm />
        </CardContent>
      </Card>
    </Container>
  );
}
