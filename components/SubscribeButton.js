import React, { useEffect, useMemo, useState } from 'react';
import { TouchableOpacity, Text, Alert } from 'react-native';
import { supabase } from '../lib/supabase';
import { ensureDjRow } from '../services/djDetailService';
import { useTheme } from '../context/ThemeContext';
import { enableNewSetAlerts } from '../services/notificationService';

export default function SubscribeButton({
  djName,
  thumbnailUrl,
  style,
  onSubbed,
  onUnsubbed,
}) {
  const { colors } = useTheme();
  const canonicalName = useMemo(
    () => (djName || '').trim().toLowerCase(),
    [djName]
  );

  const [djId, setDjId] = useState(null);
  const [isSubbed, setIsSubbed] = useState(false);
  const [loading, setLoading] = useState(false);

  
  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        if (!canonicalName) return;

        const id = await ensureDjRow({
          name: canonicalName,           
          thumbnailUrl: thumbnailUrl ?? null,
        });

        if (alive) setDjId(id || null);
      } catch (e) {
        console.log('SubscribeButton ensureDjRow error:', e?.message ?? e);
      }
    })();

    return () => {
      alive = false;
    };
  }, [canonicalName, thumbnailUrl]);

  
  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth?.user || !djId) return;

        const { data, error } = await supabase
          .from('subscriptions')
          .select('dj_id')
          .eq('user_id', auth.user.id)
          .eq('dj_id', djId)
          .maybeSingle();

        if (error) throw error;
        if (alive) setIsSubbed(!!data);
      } catch {
        
      }
    })();

    return () => {
      alive = false;
    };
  }, [djId]);

  const toggle = async () => {
    setLoading(true);

    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth?.user) {
        Alert.alert('Sign in required', 'Please sign in to subscribe.');
        return;
      }
      if (!djId) return;

      if (isSubbed) {
        const { error } = await supabase
          .from('subscriptions')
          .delete()
          .eq('user_id', auth.user.id)
          .eq('dj_id', djId);

        if (error) throw error;

        setIsSubbed(false);
        onUnsubbed?.();
        return;
      }

      const { error } = await supabase
        .from('subscriptions')
        .upsert(
          { user_id: auth.user.id, dj_id: djId },
          { onConflict: 'user_id,dj_id' }
        );

      if (error) throw error;

      setIsSubbed(true);
      onSubbed?.();
      // first subscribe: ask to allow notifications, so new sets by this DJ can alert them
      enableNewSetAlerts({ ask: true }).catch(() => {});
    } catch (e) {
      Alert.alert('Subscription error', e?.message ?? 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <TouchableOpacity
      onPress={(e) => {
        e?.stopPropagation?.(); 
        toggle();
      }}
      onPressIn={(e) => e?.stopPropagation?.()}
      disabled={loading || !canonicalName}
      hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
      style={[
        {
          alignSelf: 'flex-start',
          flexGrow: 0,
          flexShrink: 0,
          paddingVertical: 6,
          paddingHorizontal: 12,
          borderRadius: 10,
          backgroundColor: isSubbed ? (colors.isDark ? '#4a4a55' : '#999') : colors.primaryFill,
          opacity: loading ? 0.7 : 1,
        },
        style,
      ]}
    >
      <Text style={{ color: '#fff', fontWeight: '700' }}>
        {isSubbed ? 'Subscribed' : 'Subscribe'}
      </Text>
    </TouchableOpacity>
  );
}
