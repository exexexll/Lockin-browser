import { Stack } from 'expo-router';
import AlbumsScreen from '../../src/screens/AlbumsScreen';

export default function Albums() {
  return (
    <>
      <Stack.Screen options={{ title: 'Albums', headerShown: true }} />
      <AlbumsScreen />
    </>
  );
}

