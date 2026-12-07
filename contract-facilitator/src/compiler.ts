// compiler.ts
// Compiles every Solidity file in src/contracts with the bundled solc (pure JS, no downloads).
// Output is cached after first compilation — repeated deploys reuse it.
// Contracts are resolved relative to this file, so it works from ts (src/) and dist/ alike.

import fs from "fs";
import path from "path";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const solc = require("solc") as {
  compile: (input: string, options: { import: (path: string) => { contents?: string; error?: string } }) => string;
};

export interface ContractArtifact {
  abi: unknown[];
  bytecode: string;
}

export interface CompiledArtifacts {
  InvestmentBase: ContractArtifact;
  FixedReturnTimeLock: ContractArtifact;
  MockUSDC: ContractArtifact;
}

let cachedArtifacts: CompiledArtifacts | null = null;

function contractsDir(): string {
  // src/compiler.ts -> ../src/contracts ; dist/compiler.js -> ../src/contracts (shipped alongside dist)
  return path.join(__dirname, "..", "src", "contracts");
}

function findImports(importPath: string): { contents?: string; error?: string } {
  const localPath = path.join(contractsDir(), importPath);
  if (fs.existsSync(localPath)) return { contents: fs.readFileSync(localPath, "utf8") };
  return { error: `File not found: ${importPath}` };
}

export function compileContracts(): CompiledArtifacts {
  if (cachedArtifacts) return cachedArtifacts;

  console.log("Compiling contracts...");

  const dir = contractsDir();
  const sources: Record<string, { content: string }> = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sol"))) {
    sources[file] = { content: fs.readFileSync(path.join(dir, file), "utf8") };
  }

  const input = {
    language: "Solidity",
    sources,
    settings: {
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
      optimizer: { enabled: true, runs: 200 },
    },
  };

  interface SolcOutput {
    errors?: Array<{ severity: string; formattedMessage: string; message: string }>;
    contracts?: Record<string, Record<string, { abi: unknown[]; evm: { bytecode: { object: string } } }>>;
  }

  const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports })) as SolcOutput;

  if (output.errors) {
    const errors = output.errors.filter((e) => e.severity === "error");
    if (errors.length > 0) {
      throw new Error(`Compilation failed:\n${errors.map((e) => e.formattedMessage).join("\n")}`);
    }
    output.errors
      .filter((e) => e.severity === "warning")
      .forEach((w) => console.warn("Solidity warning:", w.message));
  }

  if (!output.contracts) throw new Error("No contracts in compilation output");

  const pick = (file: string, name: string): ContractArtifact => {
    const c = output.contracts?.[file]?.[name];
    if (!c) throw new Error(`Contract ${name} missing from compilation output`);
    return { abi: c.abi, bytecode: "0x" + c.evm.bytecode.object };
  };

  cachedArtifacts = {
    InvestmentBase: pick("InvestmentBase.sol", "InvestmentBase"),
    FixedReturnTimeLock: pick("FixedReturnTimeLock.sol", "FixedReturnTimeLock"),
    MockUSDC: pick("MockUSDC.sol", "MockUSDC"),
  };

  console.log("Contracts compiled successfully");
  return cachedArtifacts;
}
