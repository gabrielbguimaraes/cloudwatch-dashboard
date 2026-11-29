import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { View, StyleSheet, Platform, Image } from 'react-native';

import { SplashScreen } from '../screens/SplashScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { DashboardScreen } from '../screens/DashboardScreen';
import { MetricsDetailScreen } from '../screens/MetricsDetailScreen';
import { AlertsScreen } from '../screens/AlertsScreen';
import { AuditReportsScreen } from '../screens/AuditReportsScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import {
  OciOnboardingScreen,
  ConnectCloudsIntroScreen,
} from '../screens/OciOnboardingScreen';
import { NEUTRAL_THEME, CLOUD_PALETTES } from '../theme/tokens';
import { useAuth } from '../context/AuthContext';
import { useCloud } from '../context/CloudContext';
import {
  DashboardIcon,
  BellIcon,
  ShieldAuditIcon,
} from '../components/common/AppIcons';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const MainTabs: React.FC = () => {
  const { activeProvider, hasConnectedClouds } = useAuth();
  const { unreadAlertsCount } = useCloud();

  const activeColor = hasConnectedClouds
    ? CLOUD_PALETTES[activeProvider]?.primary || '#8AB4F8'
    : '#8AB4F8';

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: styles.tabBar,
        tabBarActiveTintColor: activeColor,
        tabBarInactiveTintColor: NEUTRAL_THEME.textSecondary,
        tabBarLabelStyle: styles.tabLabel,
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          tabBarLabel: 'PAINEL',
          tabBarIcon: ({ focused, color }) => (
            <View
              style={[
                styles.tabIconBadge,
                focused && { borderColor: color, backgroundColor: '#20242C' },
              ]}
            >
              <DashboardIcon size={17} color={color} focused={focused} />
            </View>
          ),
        }}
      />
      <Tab.Screen
        name="MetricsDetail"
        component={MetricsDetailScreen}
        options={{
          tabBarLabel: 'METRICAS',
          tabBarIcon: ({ focused, color }) => (
            <View
              style={[
                styles.tabIconBadge,
                focused && { borderColor: color, backgroundColor: '#20242C' },
              ]}
            >
              <Image
                source={require('../assets/images/analytics-2-512.png')}
                style={{ width: 17, height: 17, tintColor: color, resizeMode: 'contain' }}
              />
            </View>
          ),
        }}
      />
      <Tab.Screen
        name="Alerts"
        component={AlertsScreen}
        options={{
          tabBarLabel: 'ALERTAS',
          tabBarBadge: unreadAlertsCount > 0 ? unreadAlertsCount : undefined,
          tabBarBadgeStyle: styles.unreadTabBadge,
          tabBarIcon: ({ focused, color }) => (
            <View
              style={[
                styles.tabIconBadge,
                focused && { borderColor: color, backgroundColor: '#20242C' },
              ]}
            >
              <BellIcon size={17} color={color} focused={focused} />
            </View>
          ),
        }}
      />
      <Tab.Screen
        name="AuditReports"
        component={AuditReportsScreen}
        options={{
          tabBarLabel: 'AUDITORIA',
          tabBarIcon: ({ focused, color }) => (
            <View
              style={[
                styles.tabIconBadge,
                focused && { borderColor: color, backgroundColor: '#20242C' },
              ]}
            >
              <ShieldAuditIcon size={17} color={color} focused={focused} />
            </View>
          ),
        }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          tabBarLabel: 'CONTA',
          tabBarIcon: ({ focused, color }) => (
            <View
              style={[
                styles.tabIconBadge,
                focused && { borderColor: color, backgroundColor: '#20242C' },
              ]}
            >
              <Image
                source={require('../assets/images/settings-4-512.png')}
                style={{ width: 17, height: 17, tintColor: color, resizeMode: 'contain' }}
              />
            </View>
          ),
        }}
      />
    </Tab.Navigator>
  );
};

export const AppNavigator: React.FC = () => {
  const { isAuthenticated, justRegistered } = useAuth();

  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: NEUTRAL_THEME.background },
          animation: 'slide_from_right',
        }}
      >
        {isAuthenticated ? (
          justRegistered ? (
            <>
              <Stack.Screen name="ConnectCloudsIntro" component={ConnectCloudsIntroScreen} />
              <Stack.Screen name="OciOnboarding" component={OciOnboardingScreen} />
              <Stack.Screen name="MainTabs" component={MainTabs} />
              <Stack.Screen name="Main" component={MainTabs} />
              <Stack.Screen name="Dashboard" component={DashboardScreen} />
              <Stack.Screen name="MetricsDetailModal" component={MetricsDetailScreen} />
              <Stack.Screen name="AuditReportsModal" component={AuditReportsScreen} />
              <Stack.Screen name="AlertsModal" component={AlertsScreen} />
            </>
          ) : (
            <>
              <Stack.Screen name="MainTabs" component={MainTabs} />
              <Stack.Screen name="Main" component={MainTabs} />
              <Stack.Screen name="OciOnboarding" component={OciOnboardingScreen} />
              <Stack.Screen name="ConnectCloudsIntro" component={ConnectCloudsIntroScreen} />
              <Stack.Screen name="Dashboard" component={DashboardScreen} />
              <Stack.Screen name="MetricsDetailModal" component={MetricsDetailScreen} />
              <Stack.Screen name="AuditReportsModal" component={AuditReportsScreen} />
              <Stack.Screen name="AlertsModal" component={AlertsScreen} />
            </>
          )
        ) : (
          <>
            <Stack.Screen name="Splash" component={SplashScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: NEUTRAL_THEME.surfaceCard,
    borderTopColor: NEUTRAL_THEME.borderDefault,
    borderTopWidth: 1,
    height: 66,
    paddingBottom: 8,
    paddingTop: 8,
  },
  tabLabel: {
    fontSize: 8.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    letterSpacing: 0.4,
    marginTop: 2,
  },
  tabIconBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadTabBadge: {
    backgroundColor: '#DC2626',
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    minWidth: 16,
    height: 16,
    lineHeight: 14,
  },
});
