// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title AgentRegistry
/// @notice A minimal on-chain agent registry with the shape ENSIP-25 expects: a stable id per agent, a URI describing
///         it, and a declared ENS name. It is deliberately small — the point is to give an ENS name something real to
///         point at, so the attestation in the text record can be verified from both directions.
/// @dev This is not the canonical ERC-8004 deployment. ENSIP-25 keeps the registry address inside the record key, so
///      a reader always knows which registry is being claimed; ours publishes its own address and says so.
contract AgentRegistry {
    struct Agent {
        address owner;
        string agentURI;   // where the agent's description lives — for us, its ENS name
        string ensName;    // the ENS name this agent claims, for registry-to-ENS verification
        uint64 registeredAt;
    }

    uint256 public nextAgentId = 1;
    mapping(uint256 => Agent) private _agents;

    event AgentRegistered(uint256 indexed agentId, address indexed owner, string agentURI);
    event AgentENSUpdated(uint256 indexed agentId, string ensName);
    event AgentURIUpdated(uint256 indexed agentId, string agentURI);

    error NotAgentOwner(uint256 agentId, address caller);
    error UnknownAgent(uint256 agentId);
    error EmptyURI();

    /// @notice Register a new agent. Ids start at 1 and never repeat, so a retired id stays retired.
    function register(string calldata agentURI, string calldata ensName) external returns (uint256 agentId) {
        if (bytes(agentURI).length == 0) revert EmptyURI();
        agentId = nextAgentId++;
        _agents[agentId] = Agent({ owner: msg.sender, agentURI: agentURI, ensName: ensName, registeredAt: uint64(block.timestamp) });
        emit AgentRegistered(agentId, msg.sender, agentURI);
        if (bytes(ensName).length > 0) emit AgentENSUpdated(agentId, ensName);
    }

    function setAgentENS(uint256 agentId, string calldata ensName) external {
        Agent storage a = _agents[agentId];
        if (a.owner == address(0)) revert UnknownAgent(agentId);
        if (a.owner != msg.sender) revert NotAgentOwner(agentId, msg.sender);
        a.ensName = ensName;
        emit AgentENSUpdated(agentId, ensName);
    }

    function setAgentURI(uint256 agentId, string calldata agentURI) external {
        Agent storage a = _agents[agentId];
        if (a.owner == address(0)) revert UnknownAgent(agentId);
        if (a.owner != msg.sender) revert NotAgentOwner(agentId, msg.sender);
        if (bytes(agentURI).length == 0) revert EmptyURI();
        a.agentURI = agentURI;
        emit AgentURIUpdated(agentId, agentURI);
    }

    function getAgent(uint256 agentId) external view returns (Agent memory) {
        Agent memory a = _agents[agentId];
        if (a.owner == address(0)) revert UnknownAgent(agentId);
        return a;
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        address o = _agents[agentId].owner;
        if (o == address(0)) revert UnknownAgent(agentId);
        return o;
    }

    /// @notice The key ENSIP-25 verification reads, assembled here so a client does not have to.
    /// @dev `registry` is the ERC-7930 interoperable address of this contract on this chain.
    function registrationKey(string calldata registry, uint256 agentId) external pure returns (string memory) {
        return string.concat('agent-registration[', registry, '][', _toString(agentId), ']');
    }

    function _toString(uint256 v) private pure returns (string memory) {
        if (v == 0) return '0';
        uint256 n;
        for (uint256 t = v; t != 0; t /= 10) n++;
        bytes memory b = new bytes(n);
        for (uint256 i = n; i != 0; i--) {
            b[i - 1] = bytes1(uint8(48 + (v % 10)));
            v /= 10;
        }
        return string(b);
    }
}
