import { BillingView } from '../components/BillingView';
import { Header, Screen } from '../components/ui';

export default function Billing() {
  return (
    <Screen>
      <Header title="Plan & billing" />
      <BillingView />
    </Screen>
  );
}
