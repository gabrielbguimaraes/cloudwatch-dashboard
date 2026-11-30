import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Image } from 'react-native';
import EncryptedStorage from 'react-native-encrypted-storage';

export const SplashScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 1200,
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 1.0,
        duration: 1200,
        useNativeDriver: true,
      }),
    ]).start(async () => {
      try {
        const storedMaster = await EncryptedStorage.getItem('@master_user_profile');
        if (storedMaster) {
          navigation.replace('Login');
        } else {
          navigation.replace('Register');
        }
      } catch {
        navigation.replace('Register');
      }
    });
  }, [navigation, opacity, scale]);

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.logoWrapper, { opacity, transform: [{ scale }] }]}>
        <Image source={require('../assets/logo.png')} style={styles.logo} resizeMode="cover" />
        <Text style={styles.brand}>CloudPocket</Text>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B1120',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 24,
  },
  brand: {
    color: '#F1F5F9',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
});
