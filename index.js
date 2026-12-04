
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import Razorpay from "razorpay";
import * as crypto from "crypto";

initializeApp();

const db = getFirestore();

const razorpayKeyId = "rzp_test_U6qKQpy81PDAdQ";
const razorpayKeySecret = defineSecret("xfVdiDRtG4jfix7VfJ1708Wm");

// Create Razorpay order
export const createPaymentOrder = onRequest(
  {
    region: "asia-south1",
    secrets: [razorpayKeySecret],
    cors: true,
  },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({
        success: false,
        message: "Method not allowed",
      });
      return;
    }

    try {
      const amount = Number(req.body?.amount);

      if (!Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({
          success: false,
          message: "Invalid payment amount",
        });
        return;
      }

      const razorpay = new Razorpay({
        key_id: razorpayKeyId,
        key_secret: razorpayKeySecret.value(),
      });

      const order = await razorpay.orders.create({
        amount: Math.round(amount * 100),
        currency: "INR",
        receipt: `aquapure_${Date.now()}`,
      });

      res.status(201).json({
        success: true,
        orderId: order.id,
        amount: order.amount,
      });
    } catch (error) {
      console.error("Razorpay order error:", error);

      res.status(500).json({
        success: false,
        message: "Could not create payment order",
      });
    }
  }
);

// Verify Razorpay payment signature
export const verifyPayment = onRequest(
  {
    region: "asia-south1",
    secrets: [razorpayKeySecret],
    cors: true,
  },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ success: false });
      return;
    }

    try {
      const {
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
      } = req.body ?? {};

      if (
        !razorpayOrderId ||
        !razorpayPaymentId ||
        !razorpaySignature
      ) {
        res.status(400).json({
          success: false,
          message: "Missing payment verification details",
        });
        return;
      }

      const expectedSignature = crypto
        .createHmac("sha256", razorpayKeySecret.value())
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest("hex");

      const expected = Buffer.from(expectedSignature, "hex");
      const received = Buffer.from(razorpaySignature, "hex");

      const valid =
        expected.length === received.length &&
        crypto.timingSafeEqual(expected, received);

      res.status(200).json({
        success: valid,
      });
    } catch (error) {
      console.error("Payment verification error:", error);
      res.status(500).json({
        success: false,
        message: "Payment verification failed",
      });
    }
  }
);

// Existing order status notification
export const sendOrderStatusNotification = onDocumentUpdated(
  "orders/{orderId}",
  async (event) => {
    try {
      const before = event.data?.before.data();
      const after = event.data?.after.data();

      if (!before || !after || before.status === after.status) {
        return;
      }

      const orderId = event.params.orderId;
      const userId =
        after.customerId ?? after.userId ?? after.dealerId;

      if (!userId) {
        console.log("No customer or dealer ID found.");
        return;
      }

      const userDoc = await db.collection("users").doc(userId).get();

      if (!userDoc.exists) {
        console.log("User not found:", userId);
        return;
      }

      const token = userDoc.data()?.fcmToken;

      if (!token) {
        console.log("FCM token not found:", userId);
        return;
      }

      const newStatus = String(after.status ?? "Updated");

      await getMessaging().send({
        token,
        notification: {
          title: "AquaPure Order Update",
          body: `Your order #${orderId} is now ${newStatus}.`,
        },
        data: {
          type: "order_update",
          orderId: String(orderId),
          status: newStatus,
        },
        android: {
          priority: "high",
          notification: {
            channelId: "aquapure_notifications",
          },
        },
      });
    } catch (error) {
      console.error("Order notification error:", error);
    }
  }
);
