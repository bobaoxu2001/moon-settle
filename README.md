# moon-settle

A MoonBit library for checking processor payouts against bank credits without
a shared transaction reference. All examples use synthetic data. This project
does not connect to banks or move funds.

The first layer checks amounts in integer minor units. A batch of 10,000
with a 500 refund and a 30 fee expects a credit of 9,470. Its ID belongs to
the processor and need not appear on any bank line.

Run `moon test` with the stable MoonBit toolchain. Apache-2.0.
