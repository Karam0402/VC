// Columns that held JSON (or text arrays) in Postgres. SQL Server stores them as NVARCHAR(MAX)
// JSON text; src/json-extension.ts turns them back into objects on read and into text on write.
// Regenerate if the schema gains JSON columns or relations (see docs/setup/SQLSERVER.md).

/** model -> JSON columns (value: what an empty value looks like) */
export const JSON_FIELDS: Record<string, Record<string, "{}" | "[]" | "null">> = {
  "BusinessSettings": {
    "invoiceConfig": "{}",
    "notificationConfig": "{}",
    "paymentConfig": "{}"
  },
  "Product": {
    "tags": "[]"
  },
  "CustomerReview": {
    "imageUrls": "[]"
  },
  "CartItem": {
    "addons": "{}",
    "cakeCustomization": "null"
  },
  "Order": {
    "deliveryAddress": "null"
  },
  "CustomCakeDetail": {
    "selectedOptions": "{}"
  },
  "Payment": {
    "providerPayload": "null"
  },
  "PaymentWebhookEvent": {
    "payload": "{}"
  },
  "Refund": {
    "items": "{}"
  },
  "PosTerminal": {
    "printerConfig": "{}"
  },
  "PosSession": {
    "closingSummary": "null"
  },
  "PosSaleItem": {
    "addons": "{}"
  },
  "Notification": {
    "data": "null"
  },
  "AuditLog": {
    "before": "null",
    "after": "null"
  }
};

/** model -> relation field -> related model (for nested writes and includes) */
export const RELATIONS: Record<string, Record<string, string>> = {"Branch":{"businessHours":"BusinessHour","holidays":"BranchHoliday","deliveryChargeRules":"DeliveryChargeRule","deliverySlots":"DeliveryTimeSlot","userRoles":"UserRole","staffProfiles":"StaffProfile","productAvailability":"ProductAvailability","carts":"Cart","orders":"Order","stockLevels":"StockLevel","stockBatches":"StockBatch","stockMovements":"StockMovement","transfersOut":"StockTransfer","transfersIn":"StockTransfer","purchaseOrders":"PurchaseOrder","goodsReceipts":"GoodsReceipt","purchaseInvoices":"PurchaseInvoice","productionOrders":"ProductionOrder","kitchenTickets":"KitchenTicket","posTerminals":"PosTerminal","posSessions":"PosSession","posSales":"PosSale","staffShifts":"StaffShift","staffAttendance":"StaffAttendance","staffTasks":"StaffTask","expenses":"Expense","invoices":"Invoice","documentSequences":"DocumentSequence"},"BusinessHour":{"branch":"Branch"},"BranchHoliday":{"branch":"Branch"},"DeliveryChargeRule":{"branch":"Branch"},"DeliveryTimeSlot":{"branch":"Branch","orders":"Order"},"DocumentSequence":{"branch":"Branch"},"TaxRate":{"products":"Product"},"User":{"referredBy":"User","referrals":"User","userRoles":"UserRole","rolesGranted":"UserRole","authIdentities":"AuthIdentity","sessions":"AuthSession","passwordResetTokens":"PasswordResetToken","deviceTokens":"DeviceToken","addresses":"CustomerAddress","staffProfile":"StaffProfile","carts":"Cart","wishlistItems":"WishlistItem","orders":"Order","ordersStatusChanged":"OrderStatusHistory","couponUsages":"CouponUsage","reviews":"CustomerReview","loyaltyTransactions":"LoyaltyTransaction","notifications":"Notification","posSalesAsCustomer":"PosSale","auditLogs":"AuditLog"},"AuthIdentity":{"user":"User"},"AuthSession":{"user":"User"},"PasswordResetToken":{"user":"User"},"DeviceToken":{"user":"User"},"Role":{"userRoles":"UserRole","rolePermissions":"RolePermission"},"Permission":{"rolePermissions":"RolePermission"},"UserRole":{"user":"User","role":"Role","branch":"Branch","grantedBy":"User"},"RolePermission":{"role":"Role","permission":"Permission"},"CustomerAddress":{"user":"User","orders":"Order"},"LoyaltyTransaction":{"user":"User"},"Category":{"parent":"Category","children":"Category","products":"Product","couponCategories":"CouponCategory"},"Product":{"category":"Category","taxRate":"TaxRate","images":"ProductImage","variants":"ProductVariant","addons":"ProductAddon","availability":"ProductAvailability","recipes":"ProductRecipe","reviews":"CustomerReview","wishlistItems":"WishlistItem","couponProducts":"CouponProduct"},"ProductImage":{"product":"Product"},"ProductVariant":{"product":"Product","inventoryItem":"InventoryItem","cartItems":"CartItem","orderItems":"OrderItem","posSaleItems":"PosSaleItem","recipes":"ProductRecipe","productionOrderItems":"ProductionOrderItem"},"ProductAddon":{"product":"Product"},"ProductAvailability":{"product":"Product","branch":"Branch"},"WishlistItem":{"user":"User","product":"Product"},"CustomerReview":{"user":"User","product":"Product","orderItem":"OrderItem"},"Cart":{"user":"User","branch":"Branch","items":"CartItem"},"CartItem":{"cart":"Cart","productVariant":"ProductVariant"},"Coupon":{"products":"CouponProduct","categories":"CouponCategory","usages":"CouponUsage","orders":"Order","posSales":"PosSale"},"CouponProduct":{"coupon":"Coupon","product":"Product"},"CouponCategory":{"coupon":"Coupon","category":"Category"},"CouponUsage":{"coupon":"Coupon","user":"User","order":"Order","posSale":"PosSale"},"Order":{"branch":"Branch","customer":"User","address":"CustomerAddress","deliverySlot":"DeliveryTimeSlot","coupon":"Coupon","assignedStaff":"StaffProfile","items":"OrderItem","statusHistory":"OrderStatusHistory","payments":"Payment","refunds":"Refund","couponUsage":"CouponUsage","kitchenTickets":"KitchenTicket","invoices":"Invoice"},"OrderItem":{"order":"Order","productVariant":"ProductVariant","addons":"OrderItemAddon","cakeCustomization":"CustomCakeDetail","review":"CustomerReview","kitchenTicketItems":"KitchenTicketItem","productionItems":"ProductionOrderItem"},"OrderItemAddon":{"orderItem":"OrderItem"},"CustomCakeDetail":{"orderItem":"OrderItem"},"OrderStatusHistory":{"order":"Order","changedBy":"User"},"Payment":{"order":"Order","refunds":"Refund"},"Refund":{"order":"Order","payment":"Payment","posSale":"PosSale"},"Invoice":{"branch":"Branch","order":"Order","posSale":"PosSale"},"InventoryItem":{"productVariant":"ProductVariant","ingredient":"Ingredient","stockLevels":"StockLevel","stockBatches":"StockBatch","stockMovements":"StockMovement","transferItems":"StockTransferItem","purchaseOrderItems":"PurchaseOrderItem","goodsReceiptItems":"GoodsReceiptItem","productionWastage":"ProductionWastage","ingredientUsage":"ProductionIngredientUsage"},"Ingredient":{"inventoryItem":"InventoryItem","defaultSupplier":"Supplier","recipeIngredients":"RecipeIngredient"},"StockLevel":{"branch":"Branch","inventoryItem":"InventoryItem"},"StockBatch":{"branch":"Branch","inventoryItem":"InventoryItem","goodsReceiptItem":"GoodsReceiptItem","productionBatch":"ProductionBatch","movements":"StockMovement"},"StockMovement":{"branch":"Branch","inventoryItem":"InventoryItem","batch":"StockBatch"},"StockTransfer":{"fromBranch":"Branch","toBranch":"Branch","items":"StockTransferItem"},"StockTransferItem":{"transfer":"StockTransfer","inventoryItem":"InventoryItem"},"Supplier":{"ingredients":"Ingredient","purchaseOrders":"PurchaseOrder","goodsReceipts":"GoodsReceipt","purchaseInvoices":"PurchaseInvoice","payments":"SupplierPayment"},"PurchaseOrder":{"branch":"Branch","supplier":"Supplier","items":"PurchaseOrderItem","goodsReceipts":"GoodsReceipt"},"PurchaseOrderItem":{"purchaseOrder":"PurchaseOrder","inventoryItem":"InventoryItem"},"GoodsReceipt":{"branch":"Branch","supplier":"Supplier","purchaseOrder":"PurchaseOrder","items":"GoodsReceiptItem","invoices":"PurchaseInvoice"},"GoodsReceiptItem":{"goodsReceipt":"GoodsReceipt","inventoryItem":"InventoryItem","stockBatches":"StockBatch"},"PurchaseInvoice":{"branch":"Branch","supplier":"Supplier","goodsReceipt":"GoodsReceipt","allocations":"SupplierPaymentAllocation"},"SupplierPayment":{"supplier":"Supplier","allocations":"SupplierPaymentAllocation"},"SupplierPaymentAllocation":{"payment":"SupplierPayment","invoice":"PurchaseInvoice"},"ProductRecipe":{"product":"Product","productVariant":"ProductVariant","ingredients":"RecipeIngredient","productionOrderItems":"ProductionOrderItem"},"RecipeIngredient":{"recipe":"ProductRecipe","ingredient":"Ingredient"},"ProductionOrder":{"branch":"Branch","assignedTo":"StaffProfile","items":"ProductionOrderItem"},"ProductionOrderItem":{"productionOrder":"ProductionOrder","productVariant":"ProductVariant","recipe":"ProductRecipe","orderItem":"OrderItem","batches":"ProductionBatch","wastage":"ProductionWastage","ingredientUsage":"ProductionIngredientUsage"},"ProductionBatch":{"productionOrderItem":"ProductionOrderItem","stockBatch":"StockBatch"},"ProductionIngredientUsage":{"productionOrderItem":"ProductionOrderItem","inventoryItem":"InventoryItem"},"ProductionWastage":{"productionOrderItem":"ProductionOrderItem","inventoryItem":"InventoryItem"},"KitchenTicket":{"branch":"Branch","order":"Order","posSale":"PosSale","assignedTo":"StaffProfile","items":"KitchenTicketItem"},"KitchenTicketItem":{"ticket":"KitchenTicket","orderItem":"OrderItem","posSaleItem":"PosSaleItem"},"PosTerminal":{"branch":"Branch","sessions":"PosSession"},"PosSession":{"branch":"Branch","terminal":"PosTerminal","openedBy":"StaffProfile","closedBy":"StaffProfile","sales":"PosSale","cashMovements":"CashMovement"},"PosSale":{"branch":"Branch","session":"PosSession","cashier":"StaffProfile","customer":"User","coupon":"Coupon","items":"PosSaleItem","payments":"PosPayment","refunds":"Refund","couponUsage":"CouponUsage","kitchenTickets":"KitchenTicket","invoices":"Invoice","cashMovements":"CashMovement"},"PosSaleItem":{"posSale":"PosSale","productVariant":"ProductVariant","kitchenTicketItems":"KitchenTicketItem"},"PosPayment":{"posSale":"PosSale"},"CashMovement":{"session":"PosSession","posSale":"PosSale"},"StaffProfile":{"user":"User","branch":"Branch","shifts":"StaffShift","attendance":"StaffAttendance","tasksAssigned":"StaffTask","tasksCreated":"StaffTask","assignedOrders":"Order","productionOrders":"ProductionOrder","kitchenTickets":"KitchenTicket","posSessionsOpened":"PosSession","posSessionsClosed":"PosSession","posSales":"PosSale"},"StaffShift":{"staff":"StaffProfile","branch":"Branch","attendance":"StaffAttendance"},"StaffAttendance":{"staff":"StaffProfile","branch":"Branch","shift":"StaffShift"},"StaffTask":{"branch":"Branch","assignee":"StaffProfile","createdBy":"StaffProfile"},"ExpenseCategory":{"expenses":"Expense"},"Expense":{"branch":"Branch","category":"ExpenseCategory"},"Notification":{"user":"User"},"AuditLog":{"actor":"User"}};
