import { formatPhone } from "@erp/api-client";
import { emailLoginSchema, requestOtpSchema, verifyOtpSchema } from "@erp/validation";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import Constants from "expo-constants";
import { Image } from "expo-image";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Button, Chip, Field, FormError, s } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { apiErrors, validate, type FieldErrors } from "@/lib/form";

export default function Login() {
  const router = useRouter();
  const { reload } = useAuth();
  const [mode, setMode] = useState<"otp" | "email">("otp");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [fullName, setFullName] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErrors({});
    try {
      await fn();
    } catch (e) {
      setErrors(apiErrors(e));
    } finally {
      setBusy(false);
    }
  };
  const finish = async (isNewUser?: boolean, hasName?: boolean) => {
    await reload();
    router.dismissAll?.();
    router.replace(isNewUser && !hasName ? "/account/profile" : "/account");
  };

  const sendOtp = () => {
    const v = validate(requestOtpSchema, { phone });
    if (!v.ok) return setErrors(v.errors);
    return run(async () => {
      const r = await api.auth.requestOtp(v.data);
      setSentTo(v.data.phone);
      setResendIn(r.resendIn);
    });
  };
  const verify = () => {
    const v = validate(verifyOtpSchema, { phone: sentTo, code, fullName: fullName || undefined, referralCode: referralCode || undefined });
    if (!v.ok) return setErrors(v.errors);
    return run(async () => {
      const r = await api.auth.verifyOtp(v.data);
      await finish(r.isNewUser, !!r.user?.fullName);
    });
  };
  const emailLogin = () => {
    const v = validate(emailLoginSchema, { email, password });
    if (!v.ok) return setErrors(v.errors);
    return run(async () => {
      await api.auth.login(v.data);
      await finish();
    });
  };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <Image source={require("../../assets/logo.png")} style={{ width: 96, height: 96, borderRadius: 48, alignSelf: "center" }} accessibilityLabel={Constants.expoConfig?.name ?? "Logo"} />
        <Text style={s.h1}>Sign in or create an account</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Chip label="Mobile number" selected={mode === "otp"} onPress={() => (setMode("otp"), setErrors({}))} />
          <Chip label="Email" selected={mode === "email"} onPress={() => (setMode("email"), setErrors({}))} />
        </View>
        <FormError message={errors._} />
        {mode === "otp" ? (
          !sentTo ? (
            <>
              <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="98765 43210" value={phone} onChangeText={setPhone} error={errors.phone} />
              <Button title="Send OTP" loading={busy} onPress={sendOtp} />
            </>
          ) : (
            <>
              <Text style={s.muted}>
                Enter the 6-digit code sent to {formatPhone(sentTo)}.{" "}
                <Text style={s.link} onPress={() => (setSentTo(null), setCode(""))}>
                  Change
                </Text>
              </Text>
              <Field label="OTP" keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={6} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ""))} error={errors.code} />
              <Field label="Your name (new customers)" autoComplete="name" value={fullName} onChangeText={setFullName} error={errors.fullName} />
              <Field label="Referral code (optional)" autoCapitalize="characters" value={referralCode} onChangeText={(t) => setReferralCode(t.toUpperCase())} error={errors.referralCode} />
              <Button title="Verify and continue" loading={busy} disabled={code.length !== 6} onPress={verify} />
              <Pressable disabled={resendIn > 0 || busy} onPress={sendOtp}>
                <Text style={[s.link, { textAlign: "center", opacity: resendIn > 0 ? 0.5 : 1 }]}>{resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}</Text>
              </Pressable>
            </>
          )
        ) : (
          <>
            <Field testID="login-email" label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={email} onChangeText={setEmail} error={errors.email} />
            <Field testID="login-password" label="Password" secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} error={errors.password} />
            <Button title="Sign in" loading={busy} onPress={emailLogin} />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
