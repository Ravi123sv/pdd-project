import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.neurosignal.app',
  appName: 'NeuroSignal',
  webDir: 'out',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'neurosignal-clinical-hub.onrender.com',
      'neuroai-9d460.firebaseapp.com',
      'checkout.stripe.com'
    ]
  }
};

export default config;
