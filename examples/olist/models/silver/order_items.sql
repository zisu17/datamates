select
    order_id,
    cast(order_item_id as int) as order_item_id,
    product_id,
    seller_id,
    cast(shipping_limit_date as timestamp_ntz) as shipping_limit_date,
    cast(price as decimal(12, 2)) as price,
    cast(freight_value as decimal(12, 2)) as freight_value
from {{ source('bronze', 'bronze_order_items') }}
