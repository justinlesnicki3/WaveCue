// App.js
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { StatusBar } from 'expo-status-bar';

import React, {useState, useEffect} from 'react';
import { supabase } from './lib/supabase';

import { AppProvider } from './AppContext';
import { ClipPlaybackProvider } from './context/ClipPlaybackContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import ClipPlayerOverlay from './components/ClipPlayerOverlay';
import { navigationRef } from './navigation/navigationRef';
import NewSetAlertTaps from './components/NewSetAlertTaps';
import SharedClipLinks from './components/SharedClipLinks';
import SearchScreen from './screens/SearchScreen';
import MyDJsScreen from './screens/MyDJsScreen';
import NewSetsScreen from './screens/NewSetsScreen';
import DJDetailScreen from './screens/DJDetailScreen';
import DJLibraryScreen from './screens/DJLibraryScreen';
import MyLeaksScreen from './screens/MyLeaksScreen';
import ClipScreen from './screens/ClipScreen';
import ClipPlayerScreen from './screens/ClipPlayerScreen';
import AdjustTimeScreen from './screens/AdjustTimeScreen';
import PlaylistDetailScreen from './screens/PlaylistDetailScreen';
import SettingsScreen from './screens/SettingsScreen';
import LibraryScreen from './screens/LibraryScreen';
import AllClipsScreen from './screens/AllClipsScreen';
import SharedClipsScreen from './screens/SharedClipsScreen';
import WelcomeScreen from './screens/WelcomeScreen';
import LogIn from './screens/LoginScreen';
import SignUp from './screens/SignUpScreen';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();
const LibraryStack = createNativeStackNavigator();

// The Library tab: its menu, and the pages each row opens. They stay inside the tab, so the
// tab bar (and the mini player above it) stay put while you move between them.
function LibraryStackScreen() {
  return (
    <LibraryStack.Navigator screenOptions={{ headerShown: false }}>
      <LibraryStack.Screen name="LibraryHome" component={LibraryScreen} />
      <LibraryStack.Screen name="Playlists" component={MyLeaksScreen} />
      <LibraryStack.Screen name="SavedSets" component={DJLibraryScreen} />
      <LibraryStack.Screen name="AllClips" component={AllClipsScreen} />
      <LibraryStack.Screen name="SharedClips" component={SharedClipsScreen} />
    </LibraryStack.Navigator>
  );
}

function MainTabs() {
  const { colors } = useTheme();

  const icons = {
    Search: ['search', 'search-outline'],
    'My DJs': ['heart', 'heart-outline'],
    'New Sets': ['musical-notes', 'musical-notes-outline'],
    Library: ['library', 'library-outline'],
  };

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }) => {
          const [activeIcon, inactiveIcon] = icons[route.name] ?? ['help-circle-outline', 'help-circle-outline'];
          return <Ionicons name={focused ? activeIcon : inactiveIcon} size={size} color={color} />;
        },

        tabBarActiveTintColor: colors.tabActive,
        tabBarInactiveTintColor: colors.tabInactive,
        headerShown: false,

        tabBarBackground: () => (
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: 20,
              overflow: 'hidden',
            }}
          >
            <BlurView intensity={100} tint={colors.tabBlurTint} style={{ flex: 1 }} />
            <View
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: colors.tabGlass,
                borderWidth: 1,
                borderColor: colors.tabGlassBorder,
                borderRadius: 20,
              }}
            />
          </View>
        ),

        tabBarStyle: {
          position: 'absolute',
          bottom: 25,
          left: 20,
          right: 20,
          borderRadius: 20,
          height: 60,
          backgroundColor: 'transparent',
          borderTopWidth: 0,
          elevation: 10,
          shadowColor: '#000',
          shadowOffset: {width: 0, height: 4},
          shadowOpacity: 0.3,
          shadowRadius: 8,

        },



      })}
    >
      <Tab.Screen name="Search" component={SearchScreen} />
      <Tab.Screen name="My DJs" component={MyDJsScreen} />
      <Tab.Screen name="New Sets" component={NewSetsScreen} />
      <Tab.Screen name="Library" component={LibraryStackScreen} />
    </Tab.Navigator>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppInner />
    </ThemeProvider>
  );
}

function AppInner() {
  const { colors } = useTheme();
  // screens without their own status bar setting follow the theme
  const navTheme = {
    ...(colors.isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(colors.isDark ? DarkTheme : DefaultTheme).colors,
      background: colors.bg,
      card: colors.card,
      text: colors.text,
      border: colors.border,
      primary: colors.primary,
    },
  };

      const [session, setSession] = useState(null);

      useEffect(() => {
        supabase.auth.getSession().then(({ data: { session } }) => setSession(session));
        supabase.auth.onAuthStateChange((_event, session) => setSession(session));
    }, []);

  return (
  <GestureHandlerRootView style={{ flex: 1}}>
    <SafeAreaProvider>
    <AppProvider>
    {/* keyed to the user so signing out stops any clip that's playing */}
    <ClipPlaybackProvider key={session?.user?.id ?? 'signed-out'}>
      <NavigationContainer ref={navigationRef} theme={navTheme}>
        <StatusBar style={colors.statusBar} />
        <Stack.Navigator screenOptions={{headerShown: false}}>
          {session ? (
          <>
            <Stack.Screen name="Home" component={MainTabs} />
            <Stack.Screen name="DJDetail" component={DJDetailScreen} />
            <Stack.Screen name="Clip" component={ClipScreen} />
            <Stack.Screen name="PlaylistDetail" component={PlaylistDetailScreen} />
            <Stack.Screen name="ClipPlayer" component={ClipPlayerScreen} />
            {/* a normal screen sliding up (not a native sheet), so the mini player stays on top */}
            <Stack.Screen name="AdjustTime" component={AdjustTimeScreen} options={{ animation: 'slide_from_bottom' }} />
            <Stack.Screen
              name="Settings"
              component={SettingsScreen}
              options={{
                presentation: 'formSheet',
                animation: 'slide_from_bottom',
                sheetAllowedDetents: [0.9],
                sheetInitialDetentIndex: 0,
                sheetGrabberVisible: true,
                sheetCornerRadius: 20,
              }}
            />
          </>
          ) : (
            <>
              <Stack.Screen name="Welcome" component={WelcomeScreen} />
              <Stack.Screen name="Log In" component={LogIn} /> 
              <Stack.Screen name="Sign Up" component={SignUp} /> 
            </>
          )}
        </Stack.Navigator>
        {/* the app's one YouTube player: full size on the clip screen, mini player elsewhere */}
        {session && <ClipPlayerOverlay />}
        {/* tapping a "New set from ..." notification opens New Sets */}
        {session && <NewSetAlertTaps />}
        {/* shared clip links (https://wavecueapp.com/c/...); signed out, they wait for sign-in */}
        <SharedClipLinks signedIn={!!session} />
      </NavigationContainer>
    </ClipPlaybackProvider>
    </AppProvider>
    </SafeAreaProvider>
  </GestureHandlerRootView>
  );
}