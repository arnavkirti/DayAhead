// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title CapacityCredit
/// @notice One token = one request of a provider's inference capacity inside one delivery window.
/// @dev The whole supply is minted once, to the provider, at deployment. Only the Redeemer can burn.
contract CapacityCredit is ERC20 {
    address public immutable provider;
    address public immutable redeemer;
    uint64 public immutable windowStart; // unix seconds, inclusive
    uint64 public immutable windowEnd; // unix seconds, exclusive
    uint32 public immutable maxOutputTokens; // what one credit buys, e.g. 1000 output tokens

    error NotRedeemer();
    error BadWindow();

    constructor(
        string memory name_,
        string memory symbol_,
        address provider_,
        address redeemer_,
        uint256 supply_,
        uint64 windowStart_,
        uint64 windowEnd_,
        uint32 maxOutputTokens_
    ) ERC20(name_, symbol_) {
        if (windowEnd_ <= windowStart_) revert BadWindow();
        provider = provider_;
        redeemer = redeemer_;
        windowStart = windowStart_;
        windowEnd = windowEnd_;
        maxOutputTokens = maxOutputTokens_;
        _mint(provider_, supply_);
    }

    /// @notice Burn credits that `from` is spending. The Redeemer passes its own msg.sender as `from`.
    function burnFrom(address from, uint256 amount) external {
        if (msg.sender != redeemer) revert NotRedeemer();
        _burn(from, amount);
    }
}
