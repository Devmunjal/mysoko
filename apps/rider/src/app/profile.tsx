import { router } from 'expo-router';
import { Header, Screen } from '../components/ui';
import { RiderForm } from './onboarding';

export default function Profile() {
  return (
    <Screen>
      <Header title="My profile" />
      <RiderForm submitLabel="Save" onSaved={() => router.back()} />
    </Screen>
  );
}
