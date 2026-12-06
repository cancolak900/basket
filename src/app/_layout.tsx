import '@/i18n';

import {
  BarlowCondensed_600SemiBold,
  BarlowCondensed_700Bold,
  BarlowCondensed_800ExtraBold,
} from '@expo-google-fonts/barlow-condensed';
import { SpaceGrotesk_400Regular, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { usePendingInviteLink } from '@/features/auth/pending-link';
import { useSession } from '@/features/auth/session-store';
import { useGameSync } from '@/features/game/use-submit-attempt';
import { usePushNotifications } from '@/features/notifications/push';
import { useRealtime } from '@/features/realtime/live';
import { useAccountRestorePrompt } from '@/features/profile/profile-service';
import { ErrorView, ForceUpdate } from '@/features/system/system-screens';
import { useSystemMonitor } from '@/features/system/system-monitor';
import { useSystem } from '@/features/system/system-store';
import { ThemeProvider, useTheme } from '@/theme/theme-provider';

// A1 · Açılış: yerel splash (app.json → expo-splash-screen). Fontlar yüklenince kapanır.
void SplashScreen.preventAutoHideAsync();

function RootStack() {
  const { scheme, colors } = useTheme();
  const status = useSession((s) => s.status);
  const signedIn = status === 'signedIn';
  const updateRequired = useSystem((s) => s.updateRequired);
  useGameSync();
  useAccountRestorePrompt();
  usePushNotifications();
  useRealtime();
  usePendingInviteLink();
  useSystemMonitor();
  // F6: desteklenmeyen sürümde uygulamanın tamamı kapanır.
  if (updateRequired) return <ForceUpdate />;
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors['surface/base'] } }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="(account)" />
          <Stack.Screen name="play" options={{ gestureEnabled: false }} />
          <Stack.Screen name="form" />
          <Stack.Screen name="drill" />
          <Stack.Screen name="l/[code]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="i/[code]" />
          <Stack.Screen name="premium" options={{ presentation: 'modal' }} />
          <Stack.Screen name="notifications-permission" options={{ presentation: 'modal' }} />
          <Stack.Screen name="dev/states" options={{ presentation: 'card' }} />
          <Stack.Screen name="dev/components" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        {/* Görüntü işleme testi hesap verisi kullanmaz; test derlemesinde girişsiz açılır (ekran bayrak kapalıysa yönlendirir). */}
        <Stack.Screen name="dev/vision" options={{ gestureEnabled: false }} />
        {/* Link dönüşleri her oturum durumunda açılabilir. */}
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="auth/new-password" />
        <Stack.Screen name="auth/reset-code" />
        <Stack.Screen name="dev-login" />
      </Stack>
    </>
  );
}

/** F5 · Beklenmeyen hata: rota ağacının yerine genel hata ekranı. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <ThemeProvider>
      <ErrorView onRetry={() => void retry()} />
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold,
    SpaceGrotesk_400Regular,
    SpaceGrotesk_700Bold,
  });

  // Splash, fontlar yüklenene ve kayıtlı oturum okunana kadar açık kalır.
  const sessionReady = useSession((s) => s.status !== 'loading');
  const ready = (loaded || !!error) && sessionReady;

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <ThemeProvider>
      <RootStack />
    </ThemeProvider>
  );
}
