import { router } from 'expo-router';
import { ProfileForm } from '../components/ProfileForm';
import { Header, Screen } from '../components/ui';

export default function Profile() {
  return (
    <Screen>
      <Header title="Store profile" />
      <ProfileForm onSaved={() => router.back()} />
    </Screen>
  );
}
