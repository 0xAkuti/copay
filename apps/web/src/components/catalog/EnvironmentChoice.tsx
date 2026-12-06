import { useId } from "react";
import { useGatewayEnvironment } from "@/lib/gateway-environment";
import { environmentLabel, type GatewayEnvironment } from "@/lib/gateway-config";

export function EnvironmentChoice() {
  const { environment, setEnvironment } = useGatewayEnvironment();
  const id = useId();
  return <fieldset className="catalog-environment-choice">
    <legend>Environment</legend>
    <div>{(["mainnet", "testnet"] as GatewayEnvironment[]).map(value => <label key={value} data-selected={environment === value}>
      <input type="radio" name={`${id}-environment`} value={value} checked={environment === value} onChange={() => setEnvironment(value)} />
      <span>{environmentLabel(value)}</span>
    </label>)}</div>
  </fieldset>;
}
