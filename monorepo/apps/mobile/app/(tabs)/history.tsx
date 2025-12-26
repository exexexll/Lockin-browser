import { Stack } from 'expo-router';
import HistoryScreen from '../../src/screens/HistoryScreen';

export default function History() {
  return (
    <>
      <Stack.Screen options={{ title: 'History', headerShown: true }} />
      <HistoryScreen />
    </>
  );
}

