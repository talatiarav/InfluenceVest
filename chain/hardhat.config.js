// Local development chain only: no contracts are compiled here.
// The facilitator compiles and deploys contracts itself (including a MockUSDC).
// Accounts use Hardhat's well-known TEST mnemonic. Never use these keys on a real network.
module.exports = {
  solidity: "0.8.24",
  networks: {
    hardhat: {
      chainId: 31337,
      mining: { auto: true, interval: 0 },
    },
  },
};
