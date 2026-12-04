// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {IValidationHook} from "./interfaces/IValidationHook.sol";

/// @title BidCapHook
/// @notice CCA validation hook: only registered agents may bid, and no agent may put more than
///         `maxCurrencyPerBidder` into one auction. Stops one buyer hoarding a day's capacity.
/// @dev The auction calls validate() with itself as msg.sender, so totals are kept per auction.
contract BidCapHook is IValidationHook {
    address public immutable provider;
    uint256 public immutable maxCurrencyPerBidder; // in currency base units (wei for ETH)

    mapping(address => bool) public isAgent;
    mapping(address => mapping(address => uint256)) public bidTotal; // auction => bid owner => amount

    event AgentSet(address indexed agent, bool allowed);

    error NotProvider();
    error NotRegisteredAgent(address owner);
    error OverBidderCap(address owner, uint256 total, uint256 cap);

    constructor(address provider_, uint256 maxCurrencyPerBidder_) {
        provider = provider_;
        maxCurrencyPerBidder = maxCurrencyPerBidder_;
    }

    function setAgent(address agent, bool allowed) external {
        if (msg.sender != provider) revert NotProvider();
        isAgent[agent] = allowed;
        emit AgentSet(agent, allowed);
    }

    function validate(uint256, uint128 amount, address owner, address, bytes calldata) external {
        if (!isAgent[owner]) revert NotRegisteredAgent(owner);
        uint256 total = bidTotal[msg.sender][owner] + amount;
        if (total > maxCurrencyPerBidder) revert OverBidderCap(owner, total, maxCurrencyPerBidder);
        bidTotal[msg.sender][owner] = total;
    }
}
