// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {CapacityCredit} from "./CapacityCredit.sol";

/// @title Redeemer
/// @notice Agents spend credits here; the provider's gateway serves one job per Spent event.
contract Redeemer {
    address public immutable provider;
    mapping(address => bool) public isCredit;
    /// @dev Kept per spender, not per job id. A job id is handed privately to one agent, so keying by
    ///      job id alone let anyone who saw a spend in the mempool burn 1 wei of their own credit against
    ///      that id first and make the real spend revert. "One spender per job id" is the invariant we want.
    mapping(address => mapping(bytes32 => bool)) private jobUsedBy;

    event CreditRegistered(address indexed credit);
    event Spent(address indexed credit, address indexed spender, uint256 amount, bytes32 indexed jobId);

    error NotProvider();
    error UnknownCredit(address credit);
    error ZeroAmount();
    error JobAlreadyUsed(bytes32 jobId);
    error OutsideWindow(uint64 start, uint64 end, uint256 nowTs);

    constructor(address provider_) {
        provider = provider_;
    }

    function register(address credit) external {
        if (msg.sender != provider) revert NotProvider();
        isCredit[credit] = true;
        emit CreditRegistered(credit);
    }

    /// @notice Has `spender` already spent `jobId`?
    function jobUsed(address spender, bytes32 jobId) external view returns (bool) {
        return jobUsedBy[spender][jobId];
    }

    function spend(address credit, uint256 amount, bytes32 jobId) external {
        if (!isCredit[credit]) revert UnknownCredit(credit);
        if (amount == 0) revert ZeroAmount();
        if (jobUsedBy[msg.sender][jobId]) revert JobAlreadyUsed(jobId);
        CapacityCredit c = CapacityCredit(credit);
        uint64 start = c.windowStart();
        uint64 end = c.windowEnd();
        if (block.timestamp < start || block.timestamp >= end) revert OutsideWindow(start, end, block.timestamp);
        jobUsedBy[msg.sender][jobId] = true; // effects before the external burn, so a reentrant call sees it used
        c.burnFrom(msg.sender, amount);
        emit Spent(credit, msg.sender, amount, jobId);
    }
}
