import { useState } from "react";
import { TextInput, View } from "react-native";
import { ProductList } from "@/components/product-list";
import { s } from "@/components/ui";
import { colors } from "@/lib/theme";

export default function Search() {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  return (
    <View style={s.screen}>
      <View style={{ padding: 16, paddingBottom: 0 }}>
        <TextInput
          autoFocus
          accessibilityLabel="Search"
          placeholder="Search cakes, snacks, meals…"
          placeholderTextColor={colors.neutral[400]}
          returnKeyType="search"
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => setQ(text.trim())}
          style={[s.input, { borderRadius: 999 }]}
        />
      </View>
      {q ? <ProductList key={q} query={{ q }} /> : null}
    </View>
  );
}
